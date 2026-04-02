const scraper = require('../scraper');
const leaderboardService = require('./leaderboardService');
const CONFIG = require('../config/config');
const statsService = require('./statsService');

// In-memory cache for player search results
const searchCache = new Map();

// --- Global Scrape Guard (The "Stealth Sequencer") ---
// Ensures serialized scraping and an randomized gap between hits to the target tracker site.
let isScraping = false;
let lastScrapeTimestamp = 0;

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

    // 1. Differentiated TTL: Admin (0s), Overlay (30s), Everything else (7s)
    let ttl = CONFIG.CACHE.SEARCH_RESULT_TTL;
    if (source === 'admin') ttl = 0;
    else if (source === 'overlay') ttl = CONFIG.CACHE.OVERLAY_CACHE_TTL;

    // 2. Check if we have a fresh cached result
    if (cachedEntry && (now - cachedEntry.timestamp < ttl)) {
      console.log(`[PlayerService] 📦 CACHE HIT: Returning stored data for ${username} (${Math.round((now - cachedEntry.timestamp)/1000)}s old).`);
      return { ...cachedEntry.data, _cached: true };
    }

    // 2. Global Cooldown & Serialization Guard (State-Aware)
    // Ensures randomized global spacing for automated overlay traffic, 
    // but skips the gap entirely for manual lookups to prioritize UX.
    const isOverlay = source === 'overlay';
    const currentSpacing = isOverlay 
      ? Math.floor(Math.random() * (22000 - 12000 + 1)) + 12000 
      : 0;

    // Serialization Guard: Wait for active scrapes OR automated spacing gap
    while (isScraping || (Date.now() - lastScrapeTimestamp < currentSpacing)) {
      const remainingGap = currentSpacing - (Date.now() - lastScrapeTimestamp);
      const waitTime = isScraping ? 500 : Math.max(10, remainingGap);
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

    // 5. Update cache (Both for input name and canonical name)
    const cacheEntry = {
      timestamp: Date.now(),
      data: processedData
    };
    
    searchCache.set(cacheKey, cacheEntry);
    if (processedData.username && processedData.username.toLowerCase() !== cacheKey) {
      searchCache.set(processedData.username.toLowerCase(), cacheEntry);
    }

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
