const fs = require('fs');
const path = require('path');
const scraper = require('../scraper');
const CONFIG = require('../config/config');
const statsService = require('./statsService');

// Persistent storage settings
const CACHE_FILE = path.join(__dirname, '../leaderboard_cache.json');

// 1. Core logic to detect and parse Redis credentials
let KV_URL = process.env.KV_REST_API_URL || process.env.REDIS_REST_API_URL;
let KV_TOKEN = process.env.KV_REST_API_TOKEN || process.env.REDIS_REST_API_TOKEN;

// 2. Auto-parse REDIS_URL if REST variables are missing
if (!KV_URL && process.env.REDIS_URL) {
  try {
    const redisUrl = process.env.REDIS_URL;
    const parsed = new URL(redisUrl);

    // Upstash REST is https://HOSTNAME and password is the token
    KV_URL = `https://${parsed.hostname}`;
    KV_TOKEN = parsed.password;

    console.log(`[LeaderboardService] Auto-configured REST via URL parser. Host: ${parsed.hostname}`);
  } catch (err) {
    console.warn('[LeaderboardService] Failed to auto-parse REDIS_URL:', err.message);
  }
}

console.log(`[LeaderboardService] Storage Configuration Detected: URL=${KV_URL ? 'YES' : 'NO'}, TOKEN=${KV_TOKEN ? 'YES' : 'NO'}`);

let leaderboardCache = [];
let lastFetchTime = 0; // Timestamp of the last successful scrape
let isRefreshing = false;
let refreshPromise = null;

/**
 * Persists cache to Vercel KV (Redis) or Local File.
 */
async function saveCacheToFile() {
  const payload = {
    data: leaderboardCache,
    timestamp: lastFetchTime
  };

  // 1. Production Mode (Vercel KV / Redis)
  if (KV_URL && KV_TOKEN) {
    try {
      const response = await fetch(KV_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${KV_TOKEN}` },
        body: JSON.stringify(['SET', 'leaderboard', JSON.stringify(payload)])
      });
      const resData = await response.json();
      console.log('[LeaderboardService] Vercel KV SAVE response:', resData.result);
      return; // Stop here! Do not touch the disk in cloud mode.
    } catch (err) {
      console.error('[LeaderboardService] Failed to save to Vercel KV:', err.message);
      return; // Still stop! Even if KV fails, don't try the disk in production.
    }
  }

  // 2. Development Mode (Local Disk)
  try {
    fs.writeFileSync(CACHE_FILE, JSON.stringify(payload, null, 2));
    console.log('[LeaderboardService] Cache persisted to local disk.');
  } catch (err) {
    console.warn('[LeaderboardService] Could not save cache to disk:', err.message);
  }
}

/**
 * Loads cache from Vercel KV or local disk on startup.
 */
async function loadCacheFromFile() {
  // 1. Try Vercel KV (Production)
  if (KV_URL && KV_TOKEN) {
    try {
      console.log('[LeaderboardService] Attempting to fetch from Vercel KV...');
      const response = await fetch(KV_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${KV_TOKEN}` },
        body: JSON.stringify(['GET', 'leaderboard'])
      });

      const result = await response.json();
      const rawData = result.result;

      if (rawData) {
        const parsed = typeof rawData === 'string' ? JSON.parse(rawData) : rawData;
        if (parsed && parsed.data && parsed.data.length > 0) {
          leaderboardCache = parsed.data;
          lastFetchTime = parsed.timestamp || 0;
          console.log(`[LeaderboardService] SUCCESS: Loaded ${leaderboardCache.length} players from Vercel KV.`);
          return true;
        }
      }
      console.warn('[LeaderboardService] Vercel KV is currently empty or invalid.');
    } catch (err) {
      console.error('[LeaderboardService] Error fetching from Vercel KV:', err.message);
    }
  }

  // 2. Fallback to Local Disk
  try {
    if (fs.existsSync(CACHE_FILE)) {
      const fileContent = fs.readFileSync(CACHE_FILE, 'utf-8');
      const parsed = JSON.parse(fileContent);
      if (parsed.data && Array.isArray(parsed.data) && parsed.data.length > 0) {
        leaderboardCache = parsed.data;
        lastFetchTime = parsed.timestamp || 0;
        console.log(`[LeaderboardService] Cache loaded from local disk (${leaderboardCache.length} players).`);
        return true;
      }
    }
  } catch (err) {
    console.error('[LeaderboardService] Error loading local cache:', err.message);
  }
  return false;
}

/**
 * The core refresh logic (Scraping).
 * @param {string} [source='cron'] - The origin (cron, manual).
 */
async function refreshCache(source = 'cron') {
  // If a refresh is already in progress, return the existing promise so others can wait for it.
  if (refreshPromise) {
    console.log(`[LeaderboardService] 🔄 Joining existing refresh process (Source: ${source})...`);
    return refreshPromise;
  }

  isRefreshing = true;
  console.log(`[LeaderboardService] Scrape triggered via ${source.toUpperCase()}: refreshing data...`);

  // 🛰️ Telemetry: Record attempt to hit Oli Tracker server
  statsService.recordScrape(source, 'leaderboard').catch(() => { });

  // Create the shared promise
  refreshPromise = (async () => {
    try {
      console.log(`[LeaderboardService] 🔄 Refreshing leaderboard cache... [SOURCE: ${source.toUpperCase()}]`);

      let leaderboard;
      try {
        leaderboard = await scraper.scrapeTopPlayers(source);
      } catch (err) {
        // 🛰️ Telemetry: Record Leaderboard Scrape Failure (Blocks, etc)
        statsService.recordError(source, 'leaderboard', err.response?.statusCode || err.status || 500, err.message).catch(() => { });
        throw err;
      }

      if (leaderboard && leaderboard.length > 0) {
        leaderboardCache = leaderboard;
        lastFetchTime = Date.now();
        await saveCacheToFile(); // Ensure save is awaited in the refresh process
        console.log(`[LeaderboardService] Update complete. Total: ${leaderboardCache.length} players.`);
      } else {
        console.warn('[LeaderboardService] Scraper returned no results. Keeping existing cache.');
      }
    } catch (err) {
      console.error(`[LeaderboardService] Scrape via ${source} failed. Keeping existing cache:`, err.message);
    } finally {
      isRefreshing = false;
      refreshPromise = null; // Important: Clear the promise so it can run again later
    }
  })();

  return refreshPromise;
}

/**
 * Initial startup: Load from file and start the first background refresh.
 */
async function initialize() {
  console.log(`[LeaderboardService] Initializing. Storage Mode: ${KV_URL ? 'CLOUD (Vercel KV)' : 'LOCAL (Filesystem)'}`);

  // 1. Try to load old data first (Vercel KV or File)
  await loadCacheFromFile();

  // 2. PASSIVE REFRESH: Controlled via Cron Jobs (Vercel)
  // The logic is now handled by the /api/admin/refresh-leaderboard route.

  // 3. Initial check: If cache is very old or empty, trigger refresh
  const now = Date.now();
  if (leaderboardCache.length === 0 || (now - lastFetchTime) > CONFIG.CACHE.INITIAL_BOOT_THRESHOLD) {
    console.log('[LeaderboardService] Initial background refresh started.');
    refreshCache('boot').catch(err => console.error('[LeaderboardService] Initial refresh failed:', err.message));
  }
}

/**
 * Returns the desired next rank info from the in-memory cache.
 */
async function getNextRankInfo(currentRankStr, playerElo, source = 'web') {
  // ACTIVE REFRESH: Only if data is > 1h old (Fallback since Cron handles 15m refreshes)
  const now = Date.now();
  if (now - lastFetchTime >= CONFIG.CACHE.USER_TRIGGER_THRESHOLD) {
    console.log(`[LeaderboardService] Active request (${source}) triggered fallback refresh...`);
    await refreshCache('fallback_' + source);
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
 * Returns rank info of the player immediately behind (The person you are leading).
 */
async function getLeadRankInfo(currentRankStr, playerElo, source = 'web') {
  const now = Date.now();
  if (now - lastFetchTime >= CONFIG.CACHE.USER_TRIGGER_THRESHOLD) {
    await refreshCache('fallback_' + source);
  }

  if (leaderboardCache.length === 0) return null;

  const rankMatch = currentRankStr ? currentRankStr.match(/#(\d+)/) : null;
  const currentRankNum = rankMatch ? parseInt(rankMatch[1], 10) : null;

  if (!currentRankNum || currentRankNum >= 100) return null;

  const targetRankNum = currentRankNum + 1;
  const targetPlayer = leaderboardCache.find(p => p.rank === targetRankNum);

  if (targetPlayer) {
    const diff = playerElo - targetPlayer.elo;
    return {
      targetRank: `#${targetRankNum}`,
      targetElo: targetPlayer.elo,
      leadElo: diff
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
  refreshCache,
  getNextRankInfo,
  getLeadRankInfo,
  getLeaderboardSuggestions
};
