const fs = require('fs');
const path = require('path');
const scraper = require('../scraper');

/**
 * LeaderboardService - Final Architecture
 * - Uses file persistence to survive restarts (0ms boot).
 * - Automatic background refresh every 20 minutes (always fresh).
 * - Zero impact on user response time.
 */

// Private state
const CACHE_FILE = path.join(__dirname, '../leaderboard_cache.json');
let leaderboardCache = [];
let lastFetchTime = 0; // Timestamp of the last successful scrape
let isRefreshing = false;

const ACTIVE_REFRESH_THRESHOLD = 15 * 60 * 1000; // 15 mins if active users
const PASSIVE_REFRESH_THRESHOLD = 30 * 60 * 1000; // 30 mins if no activity (Keep-alive)

/**
 * Persists cache to local file for survival on restarts.
 */
function saveCacheToFile() {
  try {
    fs.writeFileSync(CACHE_FILE, JSON.stringify({
      data: leaderboardCache,
      timestamp: lastFetchTime
    }, null, 2));
    console.log('[LeaderboardService] Cache persisted to disk.');
  } catch (err) {
    console.error('[LeaderboardService] Error saving cache to file:', err.message);
  }
}

/**
 * Loads cache from disk on startup.
 */
function loadCacheFromFile() {
  try {
    if (fs.existsSync(CACHE_FILE)) {
      const fileContent = fs.readFileSync(CACHE_FILE, 'utf-8');
      const parsed = JSON.parse(fileContent);
      leaderboardCache = parsed.data || [];
      lastFetchTime = parsed.timestamp || 0;
      console.log('[LeaderboardService] Cache loaded from disk.');
      return true;
    }
  } catch (err) {
    console.error('[LeaderboardService] Error loading cache:', err.message);
  }
  return false;
}

/**
 * The core refresh logic (Scraping).
 */
async function refreshCache() {
  if (isRefreshing) return;
  
  isRefreshing = true;
  console.log('[LeaderboardService] Scraper triggered: refreshing data...');
  
  try {
    const topPlayers = await scraper.scrapeTopPlayers();
    if (topPlayers && topPlayers.length > 0) {
      leaderboardCache = topPlayers;
      lastFetchTime = Date.now();
      saveCacheToFile();
      console.log(`[LeaderboardService] Update complete. Total: ${leaderboardCache.length} players.`);
    }
  } catch (err) {
    console.error('[LeaderboardService] Scrape failed:', err.message);
  } finally {
    isRefreshing = false;
  }
}

/**
 * Initial startup: Load from file and start the first background refresh.
 */
async function initialize() {
  loadCacheFromFile();
  
  // PASSIVE REFRESH: Every 30 mins, check if we need an update (if nobody is using the site)
  setInterval(() => {
    const now = Date.now();
    if (now - lastFetchTime >= PASSIVE_REFRESH_THRESHOLD) {
      console.log('[LeaderboardService] Passive update (30m Inactivity Trigger)');
      refreshCache();
    }
  }, 60 * 1000); // Check every minute

  // Initial immediate check
  refreshCache();
}

/**
 * Returns the desired next rank info from the in-memory cache.
 */
async function getNextRankInfo(currentRankStr, playerElo) {
  // ACTIVE REFRESH: If someone is using the site and data is > 20 mins old
  const now = Date.now();
  if (now - lastFetchTime >= ACTIVE_REFRESH_THRESHOLD) {
    refreshCache(); // Fire and forget (background)
  }

  if (leaderboardCache.length === 0) return null;

  const rankMatch = currentRankStr ? currentRankStr.match(/#(\d+)/) : null;
  const currentRankNum = rankMatch ? parseInt(rankMatch[1], 10) : null;

  let targetRankNum = null;
  let targetElo = null;

  // Decide target rank
  if (currentRankNum && currentRankNum > 1) {
    targetRankNum = currentRankNum - 1;
    if (targetRankNum > 100) targetRankNum = 100;
  } else if (!currentRankNum) {
    targetRankNum = 100;
  }

  // Find target in cache
  if (targetRankNum) {
    const targetPlayer = leaderboardCache.find(p => p.rank === targetRankNum);
    if (targetPlayer) targetElo = targetPlayer.elo;
  }

  // Return data if the target has more ELO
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
  return leaderboardCache.map(p => ({
    name: p.name,
    rank: p.rank
  }));
}

module.exports = {
  initialize,
  getNextRankInfo,
  getLeaderboardSuggestions
};
