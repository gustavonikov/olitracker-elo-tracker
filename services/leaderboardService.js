const fs = require('fs');
const path = require('path');
const scraper = require('./dataResolver');
const CONFIG = require('../config/config');
const { DEFAULT_MODE, isValidMode, getModeConfig } = require('../config/rankedModes');
const statsService = require('./statsService');
const securityService = require('./securityService');
const logger = require('../utils/logger');

const kvStore = require('../utils/kvStore');

/**
 * Leaderboard Service — Factory (one isolated instance per ranked mode).
 *
 * Each instance owns its own in-memory cache, refresh lock and cold-start guards, and persists
 * to its own Redis key / local file (see config/rankedModes.js: lbKvKey, lbCacheFile).
 * The default ('br') instance is exposed through the legacy named exports for backward compatibility;
 * other modes are reached via `forMode(mode)`.
 *
 * @param {string} mode - Registered ranked mode key ('br' | 'reload').
 * @returns {Object} Leaderboard service bound to the given mode.
 */
function createLeaderboardService(mode) {
  const modeCfg = getModeConfig(mode);
  const CACHE_FILE = path.join(__dirname, '..', modeCfg.lbCacheFile);
  const tag = mode === DEFAULT_MODE ? '[LeaderboardService]' : `[LeaderboardService:${mode}]`;

  let leaderboardCache = [];
  let lastFetchTime = 0;
  let lastStorageSyncTime = 0; // Wall-clock ms of last KV read or in-instance refresh (drives warm RAM TTL)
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
        const result = await kvStore.set(modeCfg.lbKvKey, payload);
        logger.info(`${tag} Vercel KV SAVE response: ${JSON.stringify(result)}`);
        return; // Stop here! Do not touch the disk in cloud mode.
      } catch (err) {
        logger.error(`${tag} Failed to save to Vercel KV: ${err.message}`);
        return; // Still stop! Even if KV fails, don't try the disk in production.
      }
    }

    // 2. Development Mode (Local Disk)
    try {
      fs.writeFileSync(CACHE_FILE, JSON.stringify(payload, null, 2));
      logger.info(`${tag} Cache persisted to local disk.`);
    } catch (err) {
      logger.warn(`${tag} Could not save cache to disk: ${err.message}`);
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
        logger.info(`${tag} Attempting to fetch from Vercel KV...`);
        const rawData = await kvStore.get(modeCfg.lbKvKey, 1); // Added 1 retry for resilience

        if (rawData) {
          const parsed = typeof rawData === 'string' ? JSON.parse(rawData) : rawData;
          if (parsed && parsed.data && parsed.data.length > 0) {
            leaderboardCache = parsed.data;
            lastFetchTime = parsed.timestamp || 0;
            logger.info(`${tag} SUCCESS: Loaded ${leaderboardCache.length} players from Vercel KV.`);
            return true;
          }
        }
        logger.warn(`${tag} Vercel KV is empty (Key not found).`);
      } catch (err) {
        logger.error(`${tag} TECHNICAL ERROR fetching from Vercel KV: ${err.message}`);
        // Return 'error' instead of false to signify technical failure vs empty data
        return 'TECHNICAL_ERROR';
      } finally {
        lastStorageSyncTime = Date.now();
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
          logger.info(`${tag} Cache loaded from local disk (${leaderboardCache.length} players).`);
          return true;
        }
      }
    } catch (err) {
      logger.error(`${tag} Error loading local cache: ${err.message}`);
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
      logger.info(`${tag} 🔄 Joining existing refresh process (Source: ${source})...`);
      return refreshPromise;
    }

    logger.info(`${tag} Scrape triggered via ${source.toUpperCase()}: refreshing data...`);

    // Create the shared promise
    refreshPromise = (async () => {
      try {
        logger.info(`${tag} 🔄 Refreshing leaderboard cache... [SOURCE: ${source.toUpperCase()}]`);

        const isLockdown = await securityService.isLockdownActive();
        if (isLockdown) {
          const remainingS = Math.ceil(securityService.getLockdownRemaining() / 1000);
          logger.warn(`${tag} 🔒 Lockdown active. Skipping leaderboard scrape (${remainingS}s remaining).`);
          return;
        }

        let leaderboard;
        try {
          leaderboard = await scraper.scrapeTopPlayers(source, mode);
        } catch (err) {
          // 🛰️ Telemetry: Record Leaderboard Scrape Failure (Blocks, etc)
          statsService.recordError(source, 'leaderboard', err.response?.statusCode || err.status || 500, err.message).catch(() => { });
          throw err;
        }

        if (leaderboard && leaderboard.length > 0) {
          leaderboardCache = leaderboard;
          lastFetchTime = Date.now();
          lastStorageSyncTime = lastFetchTime;
          await saveCacheToFile(); // Ensure save is awaited in the refresh process
          logger.info(`${tag} Update complete. Total: ${leaderboardCache.length} players.`);
        } else {
          logger.warn(`${tag} Scraper returned no results.`);
        }
      } catch (err) {
        logger.error(`${tag} Scrape via ${source} failed: ${err.message}`);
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
  function initialize() {
    if (_loadPromise) return _loadPromise;
    _initialized = true;

    const p = (async () => {
      logger.info(`${tag} Initializing. Storage Mode: ${kvStore.isConfigured() ? 'CLOUD (Vercel KV)' : 'LOCAL (Filesystem)'}`);

      // 1. Try to load old data first (Vercel KV or File)
      const loadResult = await loadCacheFromFile();

      // 2. Initial check: If cache is very old or empty, trigger refresh
      // CRITICAL: We only trigger 'boot' if we are SURE the cache is missing (loadResult === false).
      // If loadResult is 'TECHNICAL_ERROR', we DO NOT trigger boot immediately to avoid
      // redundant scrapes during transient network issues.
      const now = Date.now();
      const isCacheEmpty = leaderboardCache.length === 0;
      const isCacheExtremelyOld = (now - lastFetchTime) > CONFIG.CACHE.INITIAL_BOOT_THRESHOLD;

      if (loadResult === false && (isCacheEmpty || isCacheExtremelyOld)) {
        logger.info(`${tag} Initial background refresh started.`);
        // NON-BLOCKING: Fire and forget the boot scrape
        refreshCache('boot').catch(err => logger.error(`${tag} Initial refresh failed: ${err.message}`));
      } else if (loadResult === 'TECHNICAL_ERROR') {
        logger.warn(`${tag} Skipping BOOT refresh due to KV technical error. Will retry on next request or cron.`);
      }
    })().finally(() => {
      if (_loadPromise === p) _loadPromise = null;
    });

    _loadPromise = p;
    return p;
  }

  /**
   * Lazy initialization and warm-instance TTL guard shared by every read path.
   * Triggers initialize() on cold start, awaits any in-flight KV load, and reloads from KV
   * once CONFIG.CACHE.LEADERBOARD_RAM_TTL has elapsed so warm instances pick up cron updates.
   *
   * @returns {Promise<void>}
   * @async
   */
  async function ensureReady() {
    if (!_initialized) {
      await initialize();
      return;
    }

    if (_loadPromise) {
      // Wait for initial/warm KV load to complete (fast, ~50-200ms) before reading cache.
      await _loadPromise;
      return;
    }

    const isRamStale = (Date.now() - lastStorageSyncTime) >= CONFIG.CACHE.LEADERBOARD_RAM_TTL;
    if (isRamStale && kvStore.isConfigured()) {
      const reloadPromise = loadCacheFromFile().finally(() => {
        if (_loadPromise === reloadPromise) _loadPromise = null;
      });
      _loadPromise = reloadPromise;
      await reloadPromise;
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
  async function getNextRankInfo(currentRankStr, playerElo, _source = 'web') {
    await ensureReady();

    if (leaderboardCache.length === 0) return null;

    const rankMatch = currentRankStr ? currentRankStr.match(/#(\d+)/) : null;
    const currentRankNum = rankMatch ? parseInt(rankMatch[1], 10) : null;

    const maxCachedRank = leaderboardCache.reduce((max, p) => (p.rank > max ? p.rank : max), 0);
    const effectiveCap = Math.min(modeCfg.unrealCap, maxCachedRank);

    let targetRankNum = null;
    let targetElo = null;

    // Decide target rank (falls back to highest cached rank when upstream pagination is truncated, e.g. top-100)
    if (currentRankNum && currentRankNum > 1) {
      targetRankNum = currentRankNum - 1;
      if (targetRankNum > effectiveCap) targetRankNum = effectiveCap;
    } else if (!currentRankNum) {
      targetRankNum = effectiveCap;
    }

    // Find target in cache
    if (targetRankNum) {
      const targetPlayer = leaderboardCache.find(p => p.rank === targetRankNum);
      if (targetPlayer) targetElo = targetPlayer.elo;
    }

    // Return data if the target has >= ELO (a tie requires 1 ELO to overtake).
    // Guard: playerElo must be > 0 — when the Oli API returns null/0 ELO (known cold-profile bug),
    // the condition targetElo >= playerElo would be true and eloNeeded would equal targetElo instead of the diff.
    if (targetElo && playerElo > 0 && targetElo >= playerElo) {
      return {
        targetRank: `#${targetRankNum}`,
        targetElo: targetElo,
        eloNeeded: Math.max(1, targetElo - playerElo)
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
  async function getLeadRankInfo(currentRankStr, playerElo, _source = 'web') {
    await ensureReady();

    if (leaderboardCache.length === 0) return null;

    const rankMatch = currentRankStr ? currentRankStr.match(/#(\d+)/) : null;
    const currentRankNum = rankMatch ? parseInt(rankMatch[1], 10) : null;

    if (!currentRankNum || currentRankNum >= modeCfg.unrealCap) return null;

    const targetRankNum = currentRankNum + 1;
    const targetPlayer = leaderboardCache.find(p => p.rank === targetRankNum);

    if (targetPlayer && playerElo > 0) {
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
    await ensureReady();

    return leaderboardCache.map(p => ({
      name: p.name,
      rank: p.rank
    }));
  }

  /**
   * Returns the ELO of a player at a given rank position from the leaderboard cache.
   * Async — awaits the KV initialization promise (_loadPromise) if it is still in flight,
   * preventing a cold-start race condition where the cache is empty because the KV read
   * has not yet resolved. After initialization resolves, reads directly from in-memory cache.
   * Implicitly scoped to the cached leaderboard: players not in it return null.
   *
   * @param {string|null} rankStr - Rank string (e.g., '#4 Unreal', '#12 Unreal').
   * @returns {Promise<number|null>} ELO value or null if the rank is not found in the cache.
   */
  async function getEloByRank(rankStr) {
    // Cold-start guard: trigger lazy init if it hasn't started yet (same pattern as getNextRankInfo).
    // Without this, a cold-start invocation where getEloByRank is called before getNextRankInfo
    // (playerService line 146 vs 192) would read an empty cache and return null, causing
    // playerEloForEnrichment to fall back to stale history ELO (e.g. 72711 → 2449 diff).
    await ensureReady();

    const match = rankStr?.match(/#(\d+)/);
    if (!match) return null;
    const rankNum = parseInt(match[1], 10);
    const player = leaderboardCache.find(p => p.rank === rankNum);
    return player?.elo ?? null;
  }

  /**
   * Returns the leaderboard rank string (e.g. '#8 Unreal') for a player found by display name.
   * Uses a case-insensitive match against leaderboard cache names.
   * The leaderboard is refreshed more frequently than the Oli stats API, so this rank
   * is more current than the `unreal_placement` returned by /stats/<epicId>.
   *
   * Returns null when the player is not in the leaderboard cache,
   * allowing callers to fall back to the API-provided rank gracefully.
   *
   * @param {string|null} playerName - Player display name to look up.
   * @returns {Promise<string|null>} Rank string (e.g. '#8 Unreal') or null if not found.
   */
  async function getRankByName(playerName) {
    if (!playerName) return null;

    await ensureReady();

    const normalizedName = playerName.toLowerCase();
    const player = leaderboardCache.find(p => p.name.toLowerCase() === normalizedName);
    if (!player) return null;

    return `#${player.rank} Unreal`;
  }

  return {
    initialize,
    refreshCache,
    getNextRankInfo,
    getLeadRankInfo,
    getLeaderboardSuggestions,
    getEloByRank,
    getRankByName
  };
}

// --- Instance registry (lazy, one per mode) ---
const instances = new Map();

/**
 * Returns the leaderboard service bound to a ranked mode (created lazily, then reused).
 * Unknown modes fall back to the default mode ('br').
 *
 * @param {string} [mode=DEFAULT_MODE] - Registered ranked mode key.
 * @returns {Object} Leaderboard service for the mode.
 */
function forMode(mode = DEFAULT_MODE) {
  const resolved = isValidMode(mode) ? mode : DEFAULT_MODE;
  if (!instances.has(resolved)) {
    instances.set(resolved, createLeaderboardService(resolved));
  }
  return instances.get(resolved);
}

// Backward compatibility: legacy named exports delegate to the default ('br') instance.
module.exports = {
  initialize: (...args) => forMode(DEFAULT_MODE).initialize(...args),
  refreshCache: (...args) => forMode(DEFAULT_MODE).refreshCache(...args),
  getNextRankInfo: (...args) => forMode(DEFAULT_MODE).getNextRankInfo(...args),
  getLeadRankInfo: (...args) => forMode(DEFAULT_MODE).getLeadRankInfo(...args),
  getLeaderboardSuggestions: (...args) => forMode(DEFAULT_MODE).getLeaderboardSuggestions(...args),
  getEloByRank: (...args) => forMode(DEFAULT_MODE).getEloByRank(...args),
  getRankByName: (...args) => forMode(DEFAULT_MODE).getRankByName(...args),
  forMode
};
