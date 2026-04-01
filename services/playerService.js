const scraper = require('../scraper');
const leaderboardService = require('./leaderboardService');
const CONFIG = require('../config/config');
const statsService = require('./statsService');

// In-memory cache for player search results
const searchCache = new Map();

/**
 * Service to handle specific player data operations.
 */
const PlayerService = {

  /**
   * Fetches and processes player data including ELO history and next rank info.
   * Uses an in-memory cache to prevent Puppeteer scraping overload.
   * @param {string} username 
   * @returns {Promise<Object>}
   */
  async getPlayerData(username, source = 'web') {
    const cacheKey = username.toLowerCase();
    const cachedEntry = searchCache.get(cacheKey);
    const now = Date.now();

    // 1. Check if we have a fresh cached result (respecting the configured TTL)
    if (cachedEntry && (now - cachedEntry.timestamp < CONFIG.CACHE.SEARCH_RESULT_TTL)) {
      console.log(`[PlayerService] 📦 CACHE HIT: Returning stored data for ${username} (${Math.round((now - cachedEntry.timestamp)/1000)}s old).`);
      return cachedEntry.data;
    }

    // 2. No fresh cache: SCRAPE!
    console.log(`[PlayerService] 🛡️ SCRAPING: Fetching fresh data for ${username}... [SOURCE: ${source.toUpperCase()}]`);
    statsService.recordScrape(source, 'player', username).catch(() => {});
    
    let result;
    try {
      result = await scraper.scrapePlayerElo(username, source);
    } catch (err) {
      // 🛰️ Telemetry: Record Scraper Failure (Blocks, Timeouts, etc)
      statsService.recordError(source, 'player', err.status || 500, err.message, username).catch(() => {});
      throw err;
    }

    // Logging logic (for dashboard visibility)
    if (result.rawBuckets) {
      console.log(`[PlayerService] ✅ Processed ${result.username}: ${result.rawBuckets.length} day(s) found.`);
    }

    // 3. Enrich with Next Rank information
    const latestDay = result.days && result.days[0];
    const currentRank = latestDay?.rank;
    const currentElo = latestDay?.currentElo || 0;

    const nextRank = await leaderboardService.getNextRankInfo(currentRank, currentElo, source);
    const leadRank = await leaderboardService.getLeadRankInfo(currentRank, currentElo, source);

    // 4. Transform to final UI-ready structure
    const processedData = {
      username: result.username,
      days: result.days,
      progression: result.progression,
      url: result.url,
      nextRank,
      leadRank
    };

    // 5. Update cache before returning
    searchCache.set(cacheKey, {
      timestamp: now,
      data: processedData
    });

    return processedData;
  },

  /**
   * Clears the in-memory cache. Used for testing.
   */
  __clearCache() {
    searchCache.clear();
  }
};

module.exports = PlayerService;
