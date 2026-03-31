const scraper = require('../scraper');

/**
 * LeaderboardService - Encapsulates leaderboard data caching and rank calculations.
 * Following SOLID (Single Responsibility) and Clean Code principles.
 */

// Private state of the service
let leaderboardCache = [];
let lastLeaderboardFetch = 0;
const LEADERBOARD_TTL = 20 * 60 * 1000; // 20 minutes cache

/**
 * Ensures the leaderboard cache is up-to-date.
 * Fetches new data if the cache has expired or is empty.
 */
async function ensureCache() {
  const now = Date.now();
  if (now - lastLeaderboardFetch > LEADERBOARD_TTL || leaderboardCache.length === 0) {
    console.log('[LeaderboardService] Refreshing Top 100 cache...');
    try {
      const topPlayers = await scraper.scrapeTopPlayers();
      if (topPlayers && topPlayers.length > 0) {
        leaderboardCache = topPlayers;
        lastLeaderboardFetch = now;
        console.log(`[LeaderboardService] Cache updated with ${leaderboardCache.length} players.`);
      }
    } catch (err) {
      console.error('[LeaderboardService] Failed to update leaderboard cache:', err.message);
    }
  }
}

/**
 * Calculates the ELO gap and the next leaderboard rank for a given ELO.
 * @param {string} currentRankStr - The current rank string (e.g. "#12 Global").
 * @param {number} playerElo - The current ELO of the player.
 * @returns {Object|null} - Information about the next rank.
 */
async function getNextRankInfo(currentRankStr, playerElo) {
  await ensureCache();
  if (!playerElo || leaderboardCache.length === 0) return null;

  // Extract rank number (e.g. "#12" -> 12)
  const rankMatch = currentRankStr ? currentRankStr.match(/#(\d+)/) : null;
  const currentRankNum = rankMatch ? parseInt(rankMatch[1], 10) : null;

  let targetRankNum = null;
  let targetElo = null;

  if (currentRankNum && currentRankNum > 1) {
    // Case 1: Player is on the leaderboard (Rank 2-100+)
    targetRankNum = currentRankNum - 1;
    // We only track up to 100 in cache, so if they are #105, target #100
    if (targetRankNum > 100) targetRankNum = 100;
  } else if (!currentRankNum) {
    // Case 2: Player is not on the top 100 leaderboard (Unranked or high rank)
    targetRankNum = 100;
  }

  // Find the target player in our cache
  if (targetRankNum) {
    const targetPlayer = leaderboardCache.find(p => p.rank === targetRankNum);
    if (targetPlayer) targetElo = targetPlayer.elo;
  }

  // Calculate gap
  if (targetElo && targetElo > playerElo) {
    return {
      targetRank: `#${targetRankNum}`,
      targetElo: targetElo,
      eloNeeded: targetElo - playerElo
    };
  }
  
  return null;
}

/**
 * Returns a list of player names for search suggestions.
 */
async function getLeaderboardSuggestions() {
  await ensureCache();
  return leaderboardCache.map(p => ({
    name: p.name,
    rank: p.rank
  }));
}

module.exports = {
  getNextRankInfo,
  getLeaderboardSuggestions
};
