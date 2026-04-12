const scraper = require('./dataResolver');
const leaderboardService = require('./leaderboardService');
const CONFIG = require('../config/config');
const statsService = require('./statsService');
const securityService = require('./securityService');
const playerStatsService = require('./playerStatsService');
const RadarService = require('./radarService');
const kvStore = require('../utils/kvStore');
const AppError = require('../utils/AppError');
const logger = require('../utils/logger');

// In-memory cache for player search results
const searchCache = new Map();

// Map to track ongoing scrapes to avoid redundant concurrent requests for the same player
const activeScrapePromises = new Map();
// Two-source rate limiting: API (aggressive) and Scraper (conservative anti-bot)
let lastApiCallTimestamp = 0;
let lastScraperCallTimestamp = 0;

/**
 * Service to handle specific player data operations.
 */
const PlayerService = {

  /**
   * Fetches and processes player data including ELO history and next rank info.
   * 
   * @param {string} username - Player username.
   * @param {string} [source='web'] - Request origin (e.g., 'overlay', 'admin', 'lookup').
   * @param {number|null} [previousEloOverride=null] - Last known ELO to detect changes.
   * @param {string|null} [hintTracked=null] - Force tracked status ('true' or 'false').
   * @returns {Promise<Object>} The processed player data object.
   * @throws {AppError} If username is missing or server is in lockdown.
   * @async
   */
  async getPlayerData(username, source = 'web', previousEloOverride = null, hintTracked = null) {
    if (!username) throw new AppError(400, 'Username required');
    const cacheKey = username.toLowerCase();
    const now = Date.now();
    const isOverlay = source === 'overlay';

    // 1. Differentiated TTL: Admin (0s), Overlay (30s), Default/Lookup/Compare (7s)
    let ttl = CONFIG.CACHE.SEARCH_RESULT_TTL;
    if (source === 'admin') ttl = 0;
    else if (isOverlay) ttl = CONFIG.CACHE.OVERLAY_CACHE_TTL;

    // 2. Local memory lookup (Free & Instant)
    const cachedEntry = searchCache.get(cacheKey);
    if (cachedEntry && (now - cachedEntry.timestamp < ttl)) {
      logger.info(`[PlayerService] 🎯 CACHE HIT for ${username} (Source: ${source.toUpperCase()})`);
      const cachedCurrentElo = cachedEntry.data.days && cachedEntry.data.days[0] ? cachedEntry.data.days[0].currentElo : 0;
      const isActuallyChanged = previousEloOverride && previousEloOverride > 0 && cachedCurrentElo !== parseInt(previousEloOverride, 10);

      return {
        ...cachedEntry.data,
        _cached: true,
        idleTime: now - (cachedEntry.lastEloSyncTime || now),
        eloChanged: isActuallyChanged
      };
    }

    // 3. Shared Cache Fallback (Redis - Vercel KV)
    if (!cachedEntry && (isOverlay || source === 'lookup' || source === 'compare')) {
      try {
        const sharedData = await kvStore.get(`player:cache:${cacheKey}`);
        if (sharedData) {
          const parsed = typeof sharedData === 'string' ? JSON.parse(sharedData) : sharedData;
          logger.info(`[PlayerService] 🌐 SHARED CACHE HIT for ${username} (Source: ${source.toUpperCase()})`);
          const cachedCurrentElo = parsed.days && parsed.days[0] ? parsed.days[0].currentElo : 0;
          const isActuallyChanged = previousEloOverride && previousEloOverride > 0 && cachedCurrentElo !== parseInt(previousEloOverride, 10);

          const syncTime = parsed._lastSync || now;
          searchCache.set(cacheKey, {
            data: parsed,
            timestamp: now,
            lastEloSyncTime: syncTime,
            eloChanged: isActuallyChanged
          });

          return { ...parsed, _cached: true, _shared: true, idleTime: now - syncTime, eloChanged: isActuallyChanged };
        }
      } catch (err) {
        logger.warn(`[PlayerService] Shared cache check failed for ${username}: ${err.message}`);
      }
    }

    // 4. Concurrency Lock: Atomic promise sharing
    if (activeScrapePromises.has(cacheKey)) {
      logger.info(`[PlayerService] ⏳ SCRAPE BUSY: Waiting for existing fetch of ${username}...`);
      return activeScrapePromises.get(cacheKey);
    }

    const scrapePromise = (async () => {
      try {
        const isLockdown = await securityService.isLockdownActive();
        if (isLockdown) {
          const remainingMS = securityService.getLockdownRemaining();
          throw new AppError(503, 'Server in Emergency Lockdown.', { isLockdown: true, retryAfter: remainingMS });
        }

        // Dual rate-limit gate: respect independent gaps for API vs Scraper paths.
        // API_MIN_GAP: 1-2s (their own endpoint, minimal courtesy delay)
        // SCRAPER_MIN_GAP: 25s (external site, Cloudflare anti-ban)
        if (isOverlay) {
          const now = Date.now();
          const apiGapMs = (CONFIG.SCRAPER.API_MIN_GAP || 1) * 1000;
          const scraperGapMs = (CONFIG.SCRAPER.SCRAPER_MIN_GAP || 25) * 1000;
          const apiWait = Math.max(0, apiGapMs - (now - lastApiCallTimestamp));
          const scraperWait = Math.max(0, scraperGapMs - (now - lastScraperCallTimestamp));
          const waitTime = Math.max(apiWait, scraperWait);
          if (waitTime > 0) {
            logger.info(`[PlayerService] 🛡️ Rate Gate: Waiting ${Math.ceil(waitTime / 1000)}s before fetch for ${username}...`);
            await new Promise(r => setTimeout(r, waitTime));
          }
        }

        logger.info(`[PlayerService] 🧪 FETCHING: Fresh data for ${username}... [SOURCE: ${source.toUpperCase()}]`);
        const data = await scraper.fetchPlayerData(username, source);

        // Update the appropriate timestamp based on which strategy path was used
        if (data._usedFallback) {
          lastScraperCallTimestamp = Date.now();
        } else {
          lastApiCallTimestamp = Date.now();
        }

        return data;
      } finally {
        activeScrapePromises.delete(cacheKey);
      }
    })();

    activeScrapePromises.set(cacheKey, scrapePromise);

    let result;
    try {
      result = await scrapePromise;
    } catch (err) {
      if (!err.isLockdown) {
        lastScraperCallTimestamp = Date.now();
        statsService.recordError(source, 'player', err.status || 500, err.message, username).catch(() => { });
      }
      throw err;
    }

    if (result.days) {
      logger.info(`[PlayerService] ✅ Processed ${result.username}: ${result.days.length} day(s) found.`);
    }

    // 6. Enrich with Next Rank and Persistent Stats
    const latestDay = result.days && result.days[0];
    const currentRank = latestDay?.rank;
    let currentElo = latestDay?.currentElo || 0;

    // --- ZERO-JITTER FAIL-SAFE (V4.2) ---
    // If the fresh scrape returned 0 ELO (parser failure), we try to recover from Redis.
    if (currentElo === 0) {
      try {
        const sharedData = await kvStore.get(`player:cache:${cacheKey}`);
        if (sharedData) {
          const parsed = typeof sharedData === 'string' ? JSON.parse(sharedData) : sharedData;
          const cachedElo = parsed.days && parsed.days[0] ? parsed.days[0].currentElo : 0;
          if (cachedElo > 0) {
            logger.warn(`[PlayerService] 🛡️ Zero recovered for ${username} using Redis cache (${cachedElo} ELO)`);
            // Update result for downstream use
            if (result.days && result.days[0]) result.days[0].currentElo = cachedElo;
            if (result.days && result.days[0] && !result.days[0].rank) result.days[0].rank = parsed.days[0].rank;
            currentElo = cachedElo;
          }
        }
      } catch { /* Continue with zero if recovery fails */ }
    }

    let isTracked = false;
    let persistentStats = null;

    // RADAR & SEASONAL LOGIC: Strictly for Dashboards (Lookup/Compare) and CRON.
    if (result.days && result.days.length > 0 && !isOverlay) {
      let isDirty = false;
      
      // Step 1: Determine Tracked Status (Local Hint > Redis Score)
      if (hintTracked !== null && hintTracked !== undefined) {
        isTracked = (hintTracked === 'true' || hintTracked === true);
      } else {
        isTracked = await statsService.isPlayerTracked(username);
      }

      // Step 2: If tracked, proceed with sync and stats retrieval
      if (isTracked) {
        persistentStats = await playerStatsService.getPlayerStats(username);
        
        if (source !== 'cron') {
          const { isDirty: radarDirty, isTracked: updatedIsTracked } = await RadarService.handleSync(username, persistentStats, source, isTracked);
          if (radarDirty) isDirty = true;
          isTracked = updatedIsTracked;
        }

        if (source === 'cron') {
          for (const day of result.days) {
            if (playerStatsService.applyDayUpdate(persistentStats, day)) isDirty = true;
          }
        }

        if (isDirty) {
          logger.info(`[PlayerService] 💾 SYNCING persistent stats for ${username} (Batch Update)...`);
          await playerStatsService.saveStats(username, persistentStats);
        }
      }
    }

    const nextRank = await leaderboardService.getNextRankInfo(currentRank, currentElo, source);
    const leadRank = await leaderboardService.getLeadRankInfo(currentRank, currentElo, source);

    const processedData = {
      username: result.username,
      days: result.days,
      progression: result.progression,
      url: result.url,
      _usedFallback: !!result._usedFallback,
      _epicId: result._epicId || null,
      nextRank,
      leadRank,
      _lastSync: now,
      seasonal: isOverlay ? null : {
        isTracked: isTracked,
        totalGain: (isTracked && persistentStats) ? persistentStats.totalGain : 0,
        activeDays: (isTracked && persistentStats) ? persistentStats.activeDays : 0,
        avgGain: (isTracked && persistentStats && persistentStats.activeDays > 0) ? Math.round(persistentStats.totalGain / persistentStats.activeDays) : 0,
        peak: (isTracked && persistentStats) ? persistentStats.peak : { value: 0, date: 'N/A' },
        history: (isTracked && persistentStats) ? persistentStats.history : [],
        activationDate: (isTracked && persistentStats) ? (persistentStats.activationDate || (persistentStats.history.length > 0 ? persistentStats.history[persistentStats.history.length - 1].date : null)) : null
      }
    };

    // --- MATCH DETECTION ENGINE (V4.2 RESTORED) ---
    // Detect if ELO changed from the last known state (either from Client hint or Server memory)
    let eloChanged = false;
    let lastEloSyncTime = cachedEntry ? (cachedEntry.lastEloSyncTime || now) : now;

    const previousElo = previousEloOverride ? parseInt(previousEloOverride, 10) : (cachedEntry?.data?.days?.[0]?.currentElo || 0);

    if (previousElo > 0 && currentElo > 0 && currentElo !== previousElo) {
      logger.info(`[PlayerService] 🔥 ELO Change detected for ${username}: [${previousElo}] -> [${currentElo}]`);
      eloChanged = true;
      lastEloSyncTime = now; // Reset the idle/stagnation clock
    }

    const cacheState = { data: processedData, timestamp: now, lastEloSyncTime, eloChanged };
    searchCache.set(cacheKey, cacheState);

    return { ...processedData, idleTime: now - lastEloSyncTime, eloChanged };
  },

  /**
   * Clears the in-memory search cache.
   * @private
   */
  __clearCache() {
    searchCache.clear();
  },

  /**
   * Clears all cache (Memory + Redis) for a specific user.
   * 
   * @param {string} username - Player username.
   * @returns {Promise<void>}
   * @async
   */
  async clearPlayerCache(username) {
    if (!username) return;
    const cacheKey = username.toLowerCase();
    searchCache.delete(cacheKey);
    const redisKey = `player:cache:${cacheKey}`;
    try {
      await kvStore.del(redisKey);
    } catch { /* Silent fail */ }
  }
};

module.exports = PlayerService;
