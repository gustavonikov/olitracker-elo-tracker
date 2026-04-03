const scraper = require('./scraper');
const leaderboardService = require('./leaderboardService');
const CONFIG = require('../config/config');
const statsService = require('./statsService');
const securityService = require('./securityService');
const playerStatsService = require('./playerStatsService');
const AppError = require('../utils/AppError');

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

    // 2. Return fresh cached data immediately
    if (cachedEntry && (now - cachedEntry.timestamp < ttl)) {
      console.log(`[PlayerService] 🎯 CACHE HIT for ${username} (Source: ${source.toUpperCase()})`);
      return {
        ...cachedEntry.data,
        _cached: true,
        idleTime: now - (cachedEntry.lastEloSyncTime || now),
        eloChanged: cachedEntry.eloChanged || false
      };
    }

    // 3. Emergency Switch: Check for active Lockdown (Safety First)
    const isLockdown = await securityService.isLockdownActive();
    if (isLockdown) {
      const remainingMS = securityService.getLockdownRemaining();
      console.warn(`[Security] 🚫 Lockdown active. Aborting fetch for ${username}.`);
      throw new AppError(503, 'Server in Emergency Lockdown. Automated traffic paused.', {
        isLockdown: true,
        retryAfter: remainingMS
      });
    }

    // 4. Concurrency Lock: Atomic promise sharing
    if (activeScrapePromises.has(cacheKey)) {
      console.log(`[PlayerService] ⏳ SCRAPE BUSY: Waiting for existing fetch of ${username}...`);
      return activeScrapePromises.get(cacheKey);
    }

    // 2. Select the most reliable "Previous ELO" 
    // Prefer the one provided by the client (stateless) over the volatile server memory.
    const cachedPreviousElo = cachedEntry?.data?.days[0]?.currentElo || 0;
    const previousElo = (previousEloOverride && previousEloOverride > 0) ? previousEloOverride : cachedPreviousElo;
    let lastEloSyncTime = cachedEntry?.lastEloSyncTime || now;

    // 4. Global Stealth Sequencer: Gap between ANY automated scrapes (Overlay)
    const isOverlay = source === 'overlay';
    const minGap = isOverlay ? Math.floor(Math.random() * (22000 - 12000 + 1)) + 12000 : 0;

    const timeSinceLast = now - lastScrapeTimestamp;
    if (timeSinceLast < minGap) {
      const waitTime = Math.ceil(minGap - timeSinceLast);
      console.log(`[PlayerService] 🛡️ Stealth Gap: Waiting ${Math.ceil(waitTime / 1000)}s before starting ${username}...`);
      await new Promise(r => setTimeout(r, waitTime));
    }

    // 5. Create and store the Scrape Promise
    const scrapePromise = (async () => {
      console.log(`[PlayerService] 🧪 SCRAPING: Fresh data fetch for ${username}... [SOURCE: ${source.toUpperCase()}]`);
      try {
        const data = await scraper.scrapePlayerElo(username, source);
        lastScrapeTimestamp = Date.now();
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
      lastScrapeTimestamp = Date.now(); // Record failure as a hit too
      statsService.recordError(source, 'player', err.status || 500, err.message, username).catch(() => { });
      throw err;
    }

    // Logging logic (for dashboard visibility)
    if (result.days) {
      console.log(`[PlayerService] ✅ Processed ${result.username}: ${result.days.length} day(s) found.`);
    }

    // 6. Enrich with Next Rank and Persistent Stats
    const latestDay = result.days && result.days[0];
    const currentRank = latestDay?.rank;
    const currentElo = latestDay?.currentElo || 0;

    // --- Atomic Backfilling Logic ---
    // We check all days returned by the scraper. If we find a finalized day (like 'Yesterday') 
    // that isn't in our Redis history yet, we save it now.
    let persistentStats = await playerStatsService.getPlayerStats(username);
    if (result.days && result.days.length > 0) {
      let isDirty = false;
      for (const day of result.days) {
        if (playerStatsService.applyDayUpdate(persistentStats, day)) {
          isDirty = true;
        }
      }
      
      if (isDirty) {
        console.log(`[PlayerService] 💾 SYNCING persistent stats for ${username} (Batch Update)...`);
        await playerStatsService.saveStats(username, persistentStats);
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
      seasonal: {
        totalGain: persistentStats.totalGain,
        activeDays: persistentStats.activeDays,
        avgGain: persistentStats.activeDays > 0 ? Math.round(persistentStats.totalGain / persistentStats.activeDays) : 0,
        peak: persistentStats.peak,
        history: persistentStats.history
      }
    };

    // 7. Update cache with Hibernation tracking
    let eloChanged = false;
    
    // Diagnostic Log: See what the server "remembers" (or the client told us) vs what it "found"
    if (previousElo === 0) {
      if (source === 'overlay') {
        console.log(`[PlayerService] ❄️ Cold Start/Stateless Gap for ${username}. (Can't detect victory)`);
      }
    } else {
      const sourceOfElo = previousEloOverride ? 'CLIENT' : 'SERVER';
      console.log(`[PlayerService] ⚖️ ELO Check for ${username} (via ${sourceOfElo}): Old [${previousElo}] vs New [${currentElo}]`);
    }

    if (previousElo > 0 && currentElo !== previousElo) {
      console.log(`[PlayerService] 🔥 ELO Change detected for ${username}: Resetting hibernation clock. [+${currentElo - previousElo}]`);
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

    return { ...processedData, idleTime: Date.now() - lastEloSyncTime, eloChanged };
  },

  __clearCache() {
    searchCache.clear();
  }
};

module.exports = PlayerService;
