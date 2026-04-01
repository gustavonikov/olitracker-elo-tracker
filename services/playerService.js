const scraper = require('../scraper');
const leaderboardService = require('./leaderboardService');
const CONFIG = require('../config/config');
const statsService = require('./statsService');

// In-memory cache for player search results
const searchCache = new Map();

// --- Global Scrape Guard ---
// Ensures serialized scraping and a minimum delay between hits to the target tracker site.
let isScraping = false;
let lastScrapeTimestamp = 0;
const MIN_SCRAPE_SPACING = 10000; // 10 seconds forced gap between any two scrapes (Paranoid Mode)

/**
 * Service to handle specific player data operations.
 */
const PlayerService = {

  /**
   * Fetches and processes player data including ELO history and next rank info.
   * Uses an in-memory cache and a global cooldown to prevent scraping overload.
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

    // 2. Global Cooldown & Serialization Guard
    // If another scrape is in progress, or we just finished one, we WAIT.
    while (isScraping || (Date.now() - lastScrapeTimestamp < MIN_SCRAPE_SPACING)) {
      const waitTime = Math.max(100, MIN_SCRAPE_SPACING - (Date.now() - lastScrapeTimestamp));
      if (isScraping) {
        // Wait for current pipe to clear
        await new Promise(r => setTimeout(r, 1000));
      } else {
        console.log(`[PlayerService] 🛡️ Cooldown active. Waiting ${Math.ceil(waitTime / 1000)}s to avoid IP spike...`);
        await new Promise(r => setTimeout(r, waitTime));
      }
    }

    // LOCK: Start of critical section
    isScraping = true;
    console.log(`[PlayerService] 🧪 SCRAPING: Starting fresh data fetch for ${username}... [SOURCE: ${source.toUpperCase()}]`);
    
    let result;
    try {
      result = await scraper.scrapePlayerElo(username, source);
      lastScrapeTimestamp = Date.now(); // Record success time
    } catch (err) {
      // Record failure time too to maintain the gap
      lastScrapeTimestamp = Date.now();
      statsService.recordError(source, 'player', err.status || 500, err.message, username).catch(() => {});
      throw err;
    } finally {
      // UNLOCK: Release the pipe
      isScraping = false;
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
