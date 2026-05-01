const fs = require('fs');
const path = require('path');
const scraper = require('./dataResolver');
const CONFIG = require('../config/config');
const statsService = require('./statsService');
const securityService = require('./securityService');
const logger = require('../utils/logger');

const kvStore = require('../utils/kvStore');

const CACHE_FILE = path.join(__dirname, '../leaderboard_cache.json');

let leaderboardCache = [];
let lastFetchTime = 0; // Timestamp of the last successful scrape
let lastAttemptTime = 0; // Timestamp of the last scrape attempt (success or failure)
let refreshPromise = null;
let _loadPromise = null; // Guards against race condition on cold start: requests await KV load before checking timestamps
let _initialized = false;

/**
 * Persists cache to Vercel KV (Redis) or Local File.
 *
 * @returns {Promise<void>}
 * @async
 */
async function saveCacheToFile() {
  const payload = {
    data: leaderboardCache,
    timestamp: lastFetchTime
  };

  // 1. Production Mode (Vercel KV / Redis)
  if (kvStore.isConfigured()) {
    try {
      const result = await kvStore.set('leaderboard', payload);
      logger.info(`[LeaderboardService] Vercel KV SAVE response: ${JSON.stringify(result)}`);
      return; // Stop here! Do not touch the disk in cloud mode.
    } catch (err) {
      logger.error(`[LeaderboardService] Failed to save to Vercel KV: ${err.message}`);
      return; // Still stop! Even if KV fails, don't try the disk in production.
    }
  }

  // 2. Development Mode (Local Disk)
  try {
    fs.writeFileSync(CACHE_FILE, JSON.stringify(payload, null, 2));
    logger.info('[LeaderboardService] Cache persisted to local disk.');
  } catch (err) {
    logger.warn(`[LeaderboardService] Could not save cache to disk: ${err.message}`);
  }
}

/**
 * Loads cache from Vercel KV or local disk on startup.
 *
 * @returns {Promise<boolean|string>} True if loaded, false if empty, or 'TECHNICAL_ERROR'.
 * @async
 */
async function loadCacheFromFile() {
  // 1. Try Vercel KV (Production)
  if (kvStore.isConfigured()) {
    try {
      logger.info('[LeaderboardService] Attempting to fetch from Vercel KV...');
      const rawData = await kvStore.get('leaderboard', 1); // Added 1 retry for resilience

      if (rawData) {
        const parsed = typeof rawData === 'string' ? JSON.parse(rawData) : rawData;
        if (parsed && parsed.data && parsed.data.length > 0) {
          leaderboardCache = parsed.data;
          lastFetchTime = parsed.timestamp || 0;
          logger.info(`[LeaderboardService] SUCCESS: Loaded ${leaderboardCache.length} players from Vercel KV.`);
          return true;
        }
      }
      logger.warn('[LeaderboardService] Vercel KV is empty (Key not found).');
    } catch (err) {
      logger.error(`[LeaderboardService] TECHNICAL ERROR fetching from Vercel KV: ${err.message}`);
      // Return 'error' instead of false to signify technical failure vs empty data
      return 'TECHNICAL_ERROR';
    }
  }

  // 2. Fallback to Local Disk (Only if not in Production/Serverless)
  // Note: Vercel filesystem is ephemeral, so this is mostly for Local Dev.
  try {
    if (fs.existsSync(CACHE_FILE)) {
      const fileContent = fs.readFileSync(CACHE_FILE, 'utf-8');
      const parsed = JSON.parse(fileContent);
      if (parsed.data && Array.isArray(parsed.data) && parsed.data.length > 0) {
        leaderboardCache = parsed.data;
        lastFetchTime = parsed.timestamp || 0;
        logger.info(`[LeaderboardService] Cache loaded from local disk (${leaderboardCache.length} players).`);
        return true;
      }
    }
  } catch (err) {
    logger.error(`[LeaderboardService] Error loading local cache: ${err.message}`);
  }
  return false;
}

/**
 * The core refresh logic (Scraping).
 *
 * @param {string} [source='cron'] - The origin (cron, manual, boot, fallback).
 * @returns {Promise<void>}
 */
function refreshCache(source = 'cron') {
  // If a refresh is already in progress, return the existing promise so others can wait for it.
  if (refreshPromise) {
    logger.info(`[LeaderboardService] 🔄 Joining existing refresh process (Source: ${source})...`);
    return refreshPromise;
  }

  // Cooldown gate: fallback triggers (from overlay polls) respect a minimum interval between
  // attempts to prevent hammering a CF-blocked endpoint on every request cycle.
  // Manual, cron, and boot sources always bypass this gate.
  const now = Date.now();
  if (source.startsWith('fallback_') && lastAttemptTime > 0 && (now - lastAttemptTime) < CONFIG.CACHE.SCRAPE_RETRY_COOLDOWN_MS) {
    const remainingS = Math.ceil((CONFIG.CACHE.SCRAPE_RETRY_COOLDOWN_MS - (now - lastAttemptTime)) / 1000);
    logger.debug(`[LeaderboardService] ⏳ Retry cooldown active (${remainingS}s remaining). Skipping fallback refresh.`);
    return Promise.resolve();
  }

  logger.info(`[LeaderboardService] Scrape triggered via ${source.toUpperCase()}: refreshing data...`);
  lastAttemptTime = now;

  // Create the shared promise
  refreshPromise = (async () => {
    try {
      logger.info(`[LeaderboardService] 🔄 Refreshing leaderboard cache... [SOURCE: ${source.toUpperCase()}]`);

      const isLockdown = await securityService.isLockdownActive();
      if (isLockdown) {
        const remainingS = Math.ceil(securityService.getLockdownRemaining() / 1000);
        logger.warn(`[LeaderboardService] 🔒 Lockdown active. Skipping leaderboard scrape (${remainingS}s remaining).`);
        return;
      }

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
        logger.info(`[LeaderboardService] Update complete. Total: ${leaderboardCache.length} players.`);
      } else {
        logger.warn('[LeaderboardService] Scraper returned no results.');
      }
    } catch (err) {
      logger.error(`[LeaderboardService] Scrape via ${source} failed: ${err.message}`);
      throw err; // Re-throw so caller (Admin/Cron) knows it failed
    } finally {
      refreshPromise = null; // Important: Clear the promise so it can run again later
    }
  })();

  return refreshPromise;
}

/**
 * Initial startup: Load from KV and start the first background refresh if needed.
 *
 * @returns {Promise<void>}
 * @async
 */
async function initialize() {
  logger.info(`[LeaderboardService] Initializing. Storage Mode: ${kvStore.isConfigured() ? 'CLOUD (Vercel KV)' : 'LOCAL (Filesystem)'}`);

  // 1. Try to load old data first (Vercel KV or File)
  // Store the promise so concurrent requests on cold start can await it before checking lastFetchTime
  _loadPromise = loadCacheFromFile();
  const loadResult = await _loadPromise;

  // 2. Initial check: If cache is very old or empty, trigger refresh
  // CRITICAL: We only trigger 'boot' if we are SURE the cache is missing (loadResult === false).
  // If loadResult is 'TECHNICAL_ERROR', we DO NOT trigger boot immediately to avoid
  // redundant scrapes during transient network issues.
  const now = Date.now();
  const isCacheEmpty = leaderboardCache.length === 0;
  const isCacheExtremelyOld = (now - lastFetchTime) > CONFIG.CACHE.INITIAL_BOOT_THRESHOLD;

  if (loadResult === false && (isCacheEmpty || isCacheExtremelyOld)) {
    logger.info('[LeaderboardService] Initial background refresh started.');
    // NON-BLOCKING: Fire and forget the boot scrape
    refreshCache('boot').catch(err => logger.error(`[LeaderboardService] Initial refresh failed: ${err.message}`));
  } else if (loadResult === 'TECHNICAL_ERROR') {
    logger.warn('[LeaderboardService] Skipping BOOT refresh due to KV technical error. Will retry on next request or cron.');
  }
}

/**
 * Returns the desired next rank info from the in-memory cache.
 *
 * @param {string} currentRankStr - Current rank string (e.g., "#123").
 * @param {number} playerElo - Current ELO of the player.
 * @param {string} [source='web'] - The source of the request.
 * @returns {Promise<Object|null>} Object with targetRank, targetElo, and eloNeeded, or null.
 * @async
 */
async function getNextRankInfo(currentRankStr, playerElo, source = 'web') {
  // --- LAZY INITIALIZATION GUARD ---
  if (!_initialized) {
    _initialized = true;
    _loadPromise = initialize(); // Fire and don't re-entry
    await _loadPromise;
  } else if (_loadPromise) {
    // Wait for initial KV load to complete (fast, ~50-200ms) before checking lastFetchTime.
    // Prevents cold-start race where lastFetchTime=0 triggers a spurious fallback refresh.
    await _loadPromise;
  }

  // ACTIVE REFRESH: Only if data is > 1h old (Fallback since Cron handles 15m refreshes)
  const now = Date.now();
  // GUARD: Only trigger fallback if we actually have a valid lastFetchTime > 0.
  // This prevents hammer-scraping if Redis is simply down or timed out.
  if (lastFetchTime > 0 && (now - lastFetchTime >= CONFIG.CACHE.USER_TRIGGER_THRESHOLD)) {
    logger.info(`[LeaderboardService] Active request (${source}) triggered fallback refresh...`);
    refreshCache('fallback_' + source).catch(err => logger.warn(`[LeaderboardService] Background refresh failed silently: ${err.message}`));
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
 *
 * @param {string} currentRankStr - Current rank string (e.g., "#123").
 * @param {number} playerElo - Current ELO of the player.
 * @param {string} [source='web'] - The source of the request.
 * @returns {Promise<Object|null>} Object with targetRank, targetElo, and leadElo, or null.
 * @async
 */
async function getLeadRankInfo(currentRankStr, playerElo, source = 'web') {
  // --- LAZY INITIALIZATION GUARD ---
  if (!_initialized) {
    _initialized = true;
    _loadPromise = initialize();
    await _loadPromise;
  } else if (_loadPromise) {
    // Same cold-start guard as getNextRankInfo
    await _loadPromise;
  }

  const now = Date.now();
  // GUARD: Same as getNextRankInfo
  if (lastFetchTime > 0 && (now - lastFetchTime >= CONFIG.CACHE.USER_TRIGGER_THRESHOLD)) {
    refreshCache('fallback_' + source).catch(err => logger.warn(`[LeaderboardService] Background refresh failed silently: ${err.message}`));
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
 *
 * @returns {Promise<Array<{name: string, rank: number}>>}
 * @async
 */
async function getLeaderboardSuggestions() {
  // --- LAZY INITIALIZATION GUARD ---
  if (!_initialized) {
    _initialized = true;
    _loadPromise = initialize();
    await _loadPromise;
  } else if (_loadPromise) {
    await _loadPromise;
  }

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
