const scraper = require('../scraper');
const leaderboardService = require('./leaderboardService');
const CONFIG = require('../config/config');

/**
 * Service to handle specific player data operations.
 */
const PlayerService = {
  
  /**
   * Fetches and processes player data including ELO history and next rank info.
   * @param {string} username 
   * @returns {Promise<Object>}
   */
  async getPlayerData(username) {
    // 1. Scrape raw data
    const result = await scraper.scrapePlayerElo(username);
    
    // 2. Logging logic (for dashboard visibility) - decoupled from route
    if (result.rawBuckets) {
      console.log(`[PlayerService] Processed ${result.username}: ${result.rawBuckets.length} day(s) found.`);
    }

    // 3. Enrich with Next Rank information
    const latestDay = result.days && result.days[0];
    const nextRank = await leaderboardService.getNextRankInfo(
        latestDay?.rank, 
        latestDay?.currentElo || 0
    );

    // 4. Transform to final UI-ready structure (omit heavy rawBuckets)
    return { 
      username: result.username, 
      days: result.days, 
      progression: result.progression, 
      url: result.url,
      nextRank: nextRank
    };
  }
};

module.exports = PlayerService;
