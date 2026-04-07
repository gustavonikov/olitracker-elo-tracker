const scraper = require('./scraper');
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
let lastScrapeTimestamp = 0;

/**
 * Service to handle specific player data operations.
 */
const PlayerService = {

  /**
   * Fetches and processes player data including ELO history and next rank info.
   * @param {string} username 
   * @param {string} source
   * @returns {Promise<Object>}
   */
  async getPlayerData(username, source = 'web', previousEloOverride = null) {
    const cacheKey = username.toLowerCase();
    const cachedEntry = searchCache.get(cacheKey);
    const now = Date.now();

    // 1. Differentiated TTL: Admin (0s), Overlay (30s), Default/Lookup/Compare (7s)
    let ttl = CONFIG.CACHE.SEARCH_RESULT_TTL;
    if (source === 'admin') ttl = 0;
    else if (source === 'overlay') ttl = CONFIG.CACHE.OVERLAY_CACHE_TTL;

    // 2. Local memory lookup (Free & Instant)
    if (cachedEntry && (now - cachedEntry.timestamp < ttl)) {
      logger.info(`[PlayerService] 🎯 CACHE HIT for ${username} (Source: ${source.toUpperCase()})`);

      const cachedCurrentElo = cachedEntry.data.days && cachedEntry.data.days[0] ? cachedEntry.data.days[0].currentElo : 0;

      // IMPORTANT: Recalculate eloChanged dynamically for this specific request. 
      // If the client already has the new ELO, we don't want to re-trigger the "Stretch Cooldown".
      const isActuallyChanged = previousEloOverride && previousEloOverride > 0 && cachedCurrentElo !== parseInt(previousEloOverride, 10);

      return {
        ...cachedEntry.data,
        _cached: true,
        idleTime: now - (cachedEntry.lastEloSyncTime || now),
        eloChanged: isActuallyChanged
      };
    }

    // 3. Shared Cache Fallback (Redis - Vercel KV)
    // Only check Redis if local RAM missed and the request is from a common source (overlay/lookup)
    if (!cachedEntry && (source === 'overlay' || source === 'lookup' || source === 'compare')) {
      try {
        const sharedData = await kvStore.get(`player:cache:${cacheKey}`);
        if (sharedData) {
          const parsed = typeof sharedData === 'string' ? JSON.parse(sharedData) : sharedData;
          logger.info(`[PlayerService] 🌐 SHARED CACHE HIT for ${username} (Source: ${source.toUpperCase()})`);

          const cachedCurrentElo = parsed.days && parsed.days[0] ? parsed.days[0].currentElo : 0;
          const isActuallyChanged = previousEloOverride && previousEloOverride > 0 && cachedCurrentElo !== parseInt(previousEloOverride, 10);

          // Persistence to local RAM
          const syncTime = parsed._lastSync || now;
          searchCache.set(cacheKey, {
            data: parsed,
            timestamp: now,
            lastEloSyncTime: syncTime,
            eloChanged: isActuallyChanged
          });

          return {
            ...parsed,
            _cached: true,
            _shared: true,
            idleTime: now - syncTime,
            eloChanged: isActuallyChanged
          };
        }
      } catch (err) {
        logger.warn(`[PlayerService] Shared cache check failed for ${username}: ${err.message}`);
      }
    }

    // 4. Concurrency Lock: Atomic promise sharing (Now fully atomic & registered immediately)
    if (activeScrapePromises.has(cacheKey)) {
      logger.info(`[PlayerService] ⏳ SCRAPE BUSY: Waiting for existing fetch of ${username}...`);
      return activeScrapePromises.get(cacheKey);
    }

    // 2. Select the most reliable "Previous ELO" 
    // Prefer the one provided by the client (stateless) over the volatile server memory.
    const cachedPreviousElo = cachedEntry?.data?.days[0]?.currentElo || 0;
    const previousElo = (previousEloOverride && previousEloOverride > 0) ? previousEloOverride : cachedPreviousElo;
    let lastEloSyncTime = cachedEntry?.lastEloSyncTime || now;

    const isOverlay = source === 'overlay';

    // 4. Create and store the Scrape Promise immediately (Atomic Lock)
    // We register this BEFORE any async calls (like security check) to occupy the slot.
    const scrapePromise = (async () => {
      try {
        // --- Security Check (Inside the lock) ---
        const isLockdown = await securityService.isLockdownActive();
        if (isLockdown) {
          const remainingMS = securityService.getLockdownRemaining();
          throw new AppError(503, 'Server in Emergency Lockdown.', { isLockdown: true, retryAfter: remainingMS });
        }

        // --- Global Stealth Sequencer ---
        const baseGapMs = (CONFIG.OVERLAY.STEALTH_GAP || 25) * 1000;
        const minGap = isOverlay ? Math.floor(Math.random() * ((baseGapMs + 10000) - (baseGapMs - 10000) + 1)) + (baseGapMs - 10000) : 0;
        const nowAtWait = Date.now();
        const timeSinceLast = nowAtWait - lastScrapeTimestamp;

        if (timeSinceLast < minGap) {
          const waitTime = Math.ceil(minGap - timeSinceLast);
          logger.info(`[PlayerService] 🛡️ Stealth Gap: Waiting ${Math.ceil(waitTime / 1000)}s before starting ${username}...`);
          await new Promise(r => setTimeout(r, waitTime));
        }

        logger.info(`[PlayerService] 🧪 SCRAPING: Fresh data fetch for ${username}... [SOURCE: ${source.toUpperCase()}]`);
        const data = await scraper.scrapePlayerElo(username, source);
        lastScrapeTimestamp = Date.now();
        return data;
      } finally {
        activeScrapePromises.delete(cacheKey);
      }
    })();

    // 🔒 REGISTER THE LOCK IMMEDIATELY (Before any await yields control)
    activeScrapePromises.set(cacheKey, scrapePromise);

    let result;
    try {
      result = await scrapePromise;
    } catch (err) {
      if (!err.isLockdown) {
        lastScrapeTimestamp = Date.now();
        statsService.recordError(source, 'player', err.status || 500, err.message, username).catch(() => { });
      }
      throw err;
    }

    // Logging logic (for dashboard visibility)
    if (result.days) {
      logger.info(`[PlayerService] ✅ Processed ${result.username}: ${result.days.length} day(s) found.`);
    }

    // 6. Enrich with Next Rank and Persistent Stats
    const latestDay = result.days && result.days[0];
    const currentRank = latestDay?.rank;
    const currentElo = latestDay?.currentElo || 0;

    // --- Atomic Backfilling Logic ---
    // We check all days returned by the scraper. If we find a finalized day (like 'Yesterday') 
    // that isn't in our Redis history yet, we save it now.
    let isTracked = await statsService.isPlayerTracked(username);
    let persistentStats = await playerStatsService.getPlayerStats(username);

    if (result.days && result.days.length > 0) {
      let isDirty = false;

      // --- 2. Smart Sync, Checkpoint & Pruning ---
      // NINJA OVERLAY (V4.0): Overlays don't care about Radar. Skip entirely.
      if (source !== 'overlay') {
        const { isDirty: radarDirty, isTracked: updatedIsTracked } = await RadarService.handleSync(username, persistentStats, source);
        if (radarDirty) isDirty = true;
        isTracked = updatedIsTracked;
      }

      // Persistence Guard (V4.0): Only the CRON (or Admin manual actions) can write to Redis history.
      // Lookups and Overlays are strictly Read-Only for match history archiving.
      const shouldSkipPersistence = (source !== 'cron');

      if (!shouldSkipPersistence) {
        // Normal sync flow: update history if scrapers found new/changed days
        for (const day of result.days) {
          if (playerStatsService.applyDayUpdate(persistentStats, day)) {
            isDirty = true;
          }
        }

        if (isDirty) {
          logger.info(`[PlayerService] 💾 SYNCING persistent stats for ${username} (Batch Update)...`);
          await playerStatsService.saveStats(username, persistentStats);
        }
      } else {
        logger.debug(`[PlayerService] 🛡️ Persistence Guard: Skipping Redis archive for non-tracked player ${username}.`);
      }
    }

    const nextRank = await leaderboardService.getNextRankInfo(currentRank, currentElo, source);
    const leadRank = await leaderboardService.getLeadRankInfo(currentRank, currentElo, source);

    const processedData = {
      username: result.username,
      days: result.days,
      progression: result.progression,
      url: result.url,
      nextRank,
      leadRank,
      _lastSync: lastEloSyncTime,
      // NINJA OVERLAY (V4.0): Do not leak seasonal/radar data to the overlay for performance and privacy.
      seasonal: (source === 'overlay') ? null : {
        isTracked: isTracked,
        totalGain: isTracked ? persistentStats.totalGain : 0,
        activeDays: isTracked ? persistentStats.activeDays : 0,
        avgGain: isTracked && persistentStats.activeDays > 0 ? Math.round(persistentStats.totalGain / persistentStats.activeDays) : 0,
        peak: isTracked ? persistentStats.peak : { value: 0, date: 'N/A' },
        history: isTracked ? persistentStats.history : [],
        activationDate: isTracked ? (persistentStats.activationDate || (persistentStats.history.length > 0 ? persistentStats.history[persistentStats.history.length - 1].date : null)) : null
      }
    };

    // 7. Update cache with Hibernation tracking
    let eloChanged = false;

    // 🧠 COLD START PROTECTION: If client tells us 0, check what WE know from server cache
    let comparisonElo = previousElo;
    if (comparisonElo === 0) {
      const serverHistory = searchCache.get(cacheKey);
      if (serverHistory && serverHistory.data && serverHistory.data.days && serverHistory.data.days.length > 0) {
        comparisonElo = serverHistory.data.days[0].currentElo || 0;
      }
    }

    // Diagnostic Log: See what the server "remembers" (or the client told us) vs what it "found"
    if (previousElo === 0) {
      if (source === 'overlay') {
        const sourceOfBackup = comparisonElo > 0 ? 'SERVER_CACHE' : 'NONE';
        logger.info(`[PlayerService] ❄️ Cold Start for ${username}. Comparison ELO: [${comparisonElo}] (via ${sourceOfBackup})`);
      }
    } else if (source === 'overlay') {
      const sourceOfElo = previousEloOverride ? 'CLIENT' : 'SERVER';
      logger.info(`[PlayerService] ⚖️ ELO Check for ${username} (via ${sourceOfElo}): Old [${previousElo}] vs New [${currentElo}]`);
    }

    // Now comparisonElo is either the Client's truth or our Server's memory
    if (comparisonElo > 0 && currentElo !== comparisonElo) {
      logger.info(`[PlayerService] 🔥 ELO Change detected for ${username}: Resetting hibernation clock. [+${currentElo - comparisonElo}]`);
      lastEloSyncTime = Date.now();
      eloChanged = true;
    }

    const cacheEntry = {
      timestamp: Date.now(),
      data: processedData,
      lastEloSyncTime,
      eloChanged
    };

    searchCache.set(cacheKey, cacheEntry);
    if (processedData.username && processedData.username.toLowerCase() !== cacheKey) {
      searchCache.set(processedData.username.toLowerCase(), cacheEntry);
    }

    // 8. Shared Cache Persistence (Redis)
    // Optimization: Dashboards always refresh cache. Overlays ONLY refresh if ELO changed (Redis Tax v2).
    const shouldPersist = (source === 'lookup' || source === 'compare') || (source === 'overlay' && eloChanged);

    if (shouldPersist) {
      const redisKey = `player:cache:${cacheKey}`;
      const redisTTL = Math.round(CONFIG.CACHE.PLAYER_DATA_TTL / 1000);
      kvStore.run(['SET', redisKey, JSON.stringify(processedData), 'EX', redisTTL]).then(res => {
        if (res) logger.info(`[PlayerService] 🛰️ PERSISTED shared cache for ${username} (TTL: ${redisTTL}s)`);
      }).catch(err => logger.warn(`[PlayerService] Failed to persist shared cache for ${username}: ${err.message}`));
    }

    return { ...processedData, idleTime: Date.now() - lastEloSyncTime, eloChanged };
  },

  __clearCache() {
    searchCache.clear();
  },

  /**
   * Clears the cache for a specific player.
   * Useful when state changes (like radar activation) occur.
   * @param {string} username 
   */
  async clearPlayerCache(username) {
    if (!username) return;
    const cacheKey = username.toLowerCase();

    // 1. Clear Local RAM Cache (This worker)
    searchCache.delete(cacheKey);

    // 2. Clear Shared Cache (Redis) - Atomic invalidations for Vercel KV
    const redisKey = `player:cache:${cacheKey}`;
    try {
      await kvStore.del(redisKey);
    } catch { /* Silent fail */ }

    logger.info(`[PlayerService] 🧹 Cache (Memory + Shared) cleared for ${username}`);
  }
};

module.exports = PlayerService;
