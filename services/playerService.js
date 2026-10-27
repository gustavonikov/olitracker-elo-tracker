const scraper = require('./dataResolver');
const leaderboardService = require('./leaderboardService');
const CONFIG = require('../config/config');
const { DEFAULT_MODE, RANKED_MODES, isValidMode } = require('../config/rankedModes');
const statsService = require('./statsService');
const playerStatsService = require('./playerStatsService');
const AppError = require('../utils/AppError');
const logger = require('../utils/logger');

/**
 * Builds the in-memory cache / concurrency-lock key for a player in a ranked mode.
 * The default (BR) key stays the bare username so existing behavior and clearPlayerCache are unchanged;
 * other modes are suffixed so BR and Reload requests of the same player never cross-contaminate.
 *
 * @param {string} username - Player username (any casing).
 * @param {string} mode - Registered ranked mode key.
 * @returns {string} Cache key.
 * @private
 */
function _buildCacheKey(username, mode) {
  const base = username.toLowerCase();
  return mode === DEFAULT_MODE ? base : `${base}:${mode}`;
}

/**
 * Resolves the leaderboard service bound to a ranked mode.
 * The default mode uses the legacy named exports (identical to forMode('br')).
 *
 * @param {string} mode - Registered ranked mode key.
 * @returns {Object} Leaderboard service for the mode.
 * @private
 */
function _leaderboardFor(mode) {
  return mode === DEFAULT_MODE ? leaderboardService : leaderboardService.forMode(mode);
}

// In-memory cache for player search results
const searchCache = new Map();

// Map to track ongoing scrapes to avoid redundant concurrent requests for the same player
const activeScrapePromises = new Map();
// Rate limiting for the Oli API path
let lastApiCallTimestamp = 0;

/**
 * Service to handle specific player data operations.
 */
const PlayerService = {

  /**
   * Fetches and processes player data including ELO history and next rank info.
   *
   * @param {string} username - Player username.
   * @param {string} [source='web'] - Request origin (e.g., 'overlay', 'admin', 'lookup').
   * @param {number|null} [previousEloOverride=null] - Last known ELO to detect changes.
   * @param {boolean} [isSimplified=false] - True when request comes from a simplified layout.
   * @param {number|null} [sessionStartElo=null] - ELO captured by the overlay client before the first
   *   match of the day (from localStorage). Used as bridgeElo for overlay requests when no yesterday
   *   bucket with matches exists — zero Redis cost. More accurate than Redis bridge for fresh sessions.
   * @param {string} [mode='br'] - Ranked mode ('br' | 'reload'). Non-BR modes are overlay-only (no persistence).
   * @returns {Promise<Object>} The processed player data object.
   * @throws {AppError} If username is missing, the mode is invalid / not overlay-only, or the Oli API fails (carries upstreamStatus/upstreamBody).
   * @async
   */
  async getPlayerData(username, source = 'web', previousEloOverride = null, isSimplified = false, sessionStartElo = null, mode = DEFAULT_MODE) {
    if (!username) throw new AppError(400, 'Username required');
    if (!isValidMode(mode)) throw new AppError(400, `Invalid ranked mode '${mode}'`);
    // Scope guard: non-BR modes have no persistence layer yet (history/seasonal keys are BR-only).
    // Allowing them outside the overlay would write Reload days into BR Redis history.
    if (mode !== DEFAULT_MODE && source !== 'overlay') {
      throw new AppError(400, `Ranked mode '${mode}' is only available for the overlay`);
    }
    const cacheKey = _buildCacheKey(username, mode);
    const lb = _leaderboardFor(mode);
    const now = Date.now();
    const isOverlay = source === 'overlay';

    // 1. Differentiated TTL: Admin (0s), Overlay (30s), Default/Lookup/Compare (7s)
    let ttl = CONFIG.CACHE.SEARCH_RESULT_TTL;
    if (source === 'admin') ttl = 0;
    else if (isOverlay) ttl = CONFIG.CACHE.OVERLAY_CACHE_TTL;

    // 2. Local memory lookup (Free & Instant)
    const cachedEntry = searchCache.get(cacheKey);
    if (cachedEntry && (now - cachedEntry.timestamp < ttl)) {
      logger.debug(`[PlayerService] 🎯 CACHE HIT for ${username} (Source: ${source.toUpperCase()})`);
      const cachedCurrentElo = cachedEntry.data.days && cachedEntry.data.days[0] ? cachedEntry.data.days[0].currentElo : 0;
      const isActuallyChanged = previousEloOverride && previousEloOverride > 0 && cachedCurrentElo !== parseInt(previousEloOverride, 10);

      return {
        ...cachedEntry.data,
        _cached: true,
        idleTime: now - (cachedEntry.lastEloSyncTime || now),
        eloChanged: isActuallyChanged
      };
    }

    // 3. Concurrency Lock: Atomic promise sharing
    if (activeScrapePromises.has(cacheKey)) {
      logger.debug(`[PlayerService] ⏳ SCRAPE BUSY: Waiting for existing fetch of ${username}...`);
      return activeScrapePromises.get(cacheKey);
    }

    // ELO Day Bridge: pre-fetch persistent stats to derive the bridge ELO.
    // Bridge = endElo of the day-before-yesterday entry (stored in history by applyDayUpdate).
    // Used to compute the oldest match delta in scraperTransformer (which would otherwise be 0).
    // Skipped for overlay — only renders today's card and has no cron persistence.
    // See docs/history-persistence-policy.md — ELO Day Bridge mechanism.
    let preloadedStats = null;
    let bridgeElo = null;
    if (!isOverlay) {
      preloadedStats = await playerStatsService.getPlayerStats(username);
      const d = new Date();
      d.setUTCDate(d.getUTCDate() - 2);
      const bridgeLabel = d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });
      bridgeElo = preloadedStats.history.find(h => h.date === bridgeLabel)?.endElo ?? null;
    } else if (sessionStartElo && sessionStartElo > 0) {
      // Overlay Bridge: client-provided ELO snapshot captured before the first match of the day.
      // More accurate than Redis history for fresh sessions — zero Redis cost.
      // Only applied when overlay client sends sessionStartElo (pre-match localStorage snapshot).
      bridgeElo = sessionStartElo;
    }

    // Re-check lock: another request may have registered a scrapePromise while we
    // were awaiting the async pre-fetch above. Prevents duplicate parallel scrapes.
    if (activeScrapePromises.has(cacheKey)) {
      logger.debug(`[PlayerService] ⏳ SCRAPE BUSY (post-prefetch): rejoining existing fetch of ${username}...`);
      return activeScrapePromises.get(cacheKey);
    }

    const scrapePromise = (async () => {
      try {
        // Rate-limit gate: respect the minimum gap between Oli API calls.
        // See docs/features/overlay.md
        if (isOverlay) {
          const now = Date.now();
          const apiGapMs = (CONFIG.SCRAPER.API_MIN_GAP || 10) * 1000;
          const waitTime = Math.max(0, apiGapMs - (now - lastApiCallTimestamp));
          if (waitTime > 0) {
            logger.debug(`[PlayerService] 🛡️ Rate Gate: Waiting ${Math.ceil(waitTime / 1000)}s before fetch for ${username}...`);
            await new Promise(r => setTimeout(r, waitTime));
          }
        }

        const data = await scraper.fetchPlayerData(username, source, { bridgeElo, mode });
        lastApiCallTimestamp = Date.now();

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
      if (!err.isLockdown) {
        lastApiCallTimestamp = Date.now();
        statsService.recordError(source, 'player', err.status || 500, err.message, username).catch(() => { });
      }
      throw err;
    }

    if (result.days) {
      logger.info(`[PlayerService] ✅ Processed ${result.username}: ${result.days.length} day(s) found.`);
    }

    // [LB ELO Enrichment] Fetch the player's ELO from the LB snapshot for getNextRankInfo/getLeadRankInfo.
    // The LB cache is used exclusively for its numeric ELO value — prevents eloNeeded < 0 when the
    // API ELO is fresher than the 5-min LB cron (same-snapshot coherence for diff calculations).
    // days[0].rank and headerRank are intentionally NOT overridden: headerRank (ranked_stats) is the
    // most real-time rank source and is used for both badge display and enrichment rank targeting.
    // Graceful: if cache is cold or player is not in top-100, lbPlayerElo stays null.
    const lbRank = await lb.getRankByName(result.username);
    let lbPlayerElo = null;
    if (lbRank) {
      lbPlayerElo = await lb.getEloByRank(lbRank);
      logger.debug(`[PlayerService] 📊 LB ELO resolved for enrichment: ${result.username} at ${lbRank} → ${lbPlayerElo} ELO`);
    }

    // Leaderboard ELO Fallback:
    // ranked_stats.elo can return null/0 from the Oli API (confirmed May 2026 — Unreal duo sessions).
    // Rank fallback: headerRank can also be null during full API failure — use days[0].rank as secondary
    // rank source (match history rank is still reliable even when ranked_stats is unavailable).
    // lbEloFallback is resolved for ALL requests so that rank chip enrichment (nextRank/leadRank)
    // works in dashboard mode when Oli is cold. resolvedHeaderElo (returned as headerElo) is only
    // set from LB for simplified layouts — preserving the correct ELO detection source for hibari.
    // Graceful degradation: if cache is empty (cold start) or rank not found, both stay null.
    let resolvedHeaderElo = result.headerElo || null;
    const rankForLbFallback = result.headerRank || result.days?.[0]?.rank;
    let lbEloFallback = null;
    if (!resolvedHeaderElo && rankForLbFallback) {
      lbEloFallback = await lb.getEloByRank(rankForLbFallback);
      if (lbEloFallback && isSimplified) {
        resolvedHeaderElo = lbEloFallback;
        logger.debug(`[PlayerService] 📊 LB ELO fallback (simplified): ${username} → ${resolvedHeaderElo} (${rankForLbFallback})`);
      } else if (lbEloFallback) {
        logger.debug(`[PlayerService] 📊 LB ELO fallback (enrichment-only): ${username} → ${lbEloFallback} (${rankForLbFallback})`);
      }
    }

    // 6. Enrich with Next Rank and Persistent Stats
    const latestDay = result.days && result.days[0];
    const currentRank = latestDay?.rank;
    // ELO Fallback: if today has no matches yet (currentElo = 0), use the previous day's
    // closing ELO so that Threat/Next rank diffs are calculated correctly.
    let currentElo = latestDay?.currentElo || result.days?.[1]?.currentElo || 0;

    let isTracked = false;
    let persistentStats = null;

    // AUTOMATED ACCOUNT-LINKED TRACKING: Synchronize seasonal stats for tracked players.
    if (result.days && result.days.length > 0 && !isOverlay) {
      let isDirty = false;

      // Step 1: Determine Tracked Status (ZSET score check)
      isTracked = await statsService.isPlayerTracked(username);

      // Step 2: If tracked, proceed with sync and stats retrieval.
      // Reuse preloadedStats if already fetched (saves a duplicate Redis call).
      if (isTracked) {
        persistentStats = preloadedStats || await playerStatsService.getPlayerStats(username);

        if (source === 'cron' || source === 'force-cron') {
          const force = source === 'force-cron';
          for (const day of result.days) {
            if (playerStatsService.applyDayUpdate(persistentStats, day, force)) isDirty = true;
          }
        }

        if (isDirty) {
          logger.debug(`[PlayerService] 💾 SYNCING persistent stats for ${username}...`);
          await playerStatsService.saveStats(username, persistentStats);
        }
      }
    }

    // ELO for Threat/Next enrichment: LB ELO takes priority when the player is in the top 100
    // (ensures rank and ELO are from the same LB snapshot — prevents eloNeeded < 0 on fresh gains).
    // Falls back to resolvedHeaderElo (API real-time), then lbEloFallback, then history ELO.
    const playerEloForEnrichment = lbPlayerElo || resolvedHeaderElo || lbEloFallback || currentElo;

    // Display coherence: if the history ELO is 0 but chips were computed from lbEloFallback,
    // backfill days[0].currentElo so the stats row ("Current: X ELO") reflects the same source.
    // API data (any non-zero value) is never overwritten — falsy guard ensures priority.
    if (!currentElo && lbEloFallback && latestDay) {
      latestDay.currentElo = lbEloFallback;
      currentElo = lbEloFallback;
    }

    // Rank for enrichment: prefer headerRank (ranked_stats snapshot — updates faster than the
    // 5-min LB cron). When the player just dropped a rank, the LB cache override on days[0].rank
    // is stale and would cause getNextRankInfo to skip a position (e.g. show "to #4" for a #6).
    // LB Fallback: if headerRank is missing numeric placement (e.g. plain "Unreal"), use lbRank (#placement Unreal).
    let rankForEnrichment = result.headerRank || currentRank;
    if (lbRank && (!rankForEnrichment || !/#(\d+)/.test(rankForEnrichment))) {
      rankForEnrichment = lbRank;
      if (!result.headerRank || !/#(\d+)/.test(result.headerRank)) {
        result.headerRank = lbRank;
      }
    }
    const nextRank = await lb.getNextRankInfo(rankForEnrichment, playerEloForEnrichment, source);
    const leadRank = await lb.getLeadRankInfo(rankForEnrichment, playerEloForEnrichment, source);

    const processedData = {
      username: result.username,
      avatar: result.avatar ?? null,
      headerElo: resolvedHeaderElo ?? null,
      headerRank: result.headerRank ?? null,
      promotionProgression: result.promotionProgression ?? null,
      days: result.days,
      progression: result.progression,
      url: result.url,
      _epicId: result._epicId || null,
      nextRank,
      leadRank,
      mode,
      _lastSync: now,
      seasonal: isOverlay ? null : _buildSeasonalDTO(isTracked, persistentStats)
    };

    // --- MATCH DETECTION ENGINE (V4.3) ---
    // Detect if ELO changed from the last known state (either from Client hint or Server memory)
    let eloChanged = false;
    let lastEloSyncTime = cachedEntry ? (cachedEntry.lastEloSyncTime || now) : now;

    // ELO source is layout-dependent:
    // - Simplified: uses resolvedHeaderElo (real-time: API header → leaderboard cache).
    //   If all real-time sources are null (API bug + cold LB cache), falls back to
    //   previousEloOverride to freeze the overlay rather than cross-source comparison
    //   against days[0].currentElo (historical, slow to update = false MATCH FINISH risk).
    // - Hibari/default: uses days[0].currentElo (match history) — consistent with netChange display.
    const clientPreviousElo = previousEloOverride ? parseInt(previousEloOverride, 10) : 0;
    const currentEloForDetection = isSimplified
      ? (resolvedHeaderElo || clientPreviousElo || currentElo)
      : currentElo;
    const cachedEloForFallback = isSimplified
      ? (cachedEntry?.data?.headerElo || 0)
      : (cachedEntry?.data?.days?.[0]?.currentElo || 0);
    const previousElo = previousEloOverride ? parseInt(previousEloOverride, 10) : cachedEloForFallback;

    if (previousElo > 0 && currentEloForDetection > 0 && currentEloForDetection !== previousElo) {
      if (isOverlay) {
        logger.info(`[PlayerService] 🔥 ELO Change detected for ${username}: [${previousElo}] -> [${currentEloForDetection}]`);
      }
      eloChanged = true;
      lastEloSyncTime = now; // Reset the idle/stagnation clock
    }

    const cacheState = { data: processedData, timestamp: now, lastEloSyncTime, eloChanged };
    searchCache.set(cacheKey, cacheState);

    return { ...processedData, idleTime: now - lastEloSyncTime, eloChanged };
  },

  /**
   * Clears the in-memory search cache.
   * @private
   */
  __clearCache() {
    searchCache.clear();
  },

  /**
   * Clears all cache (Memory + Redis) for a specific user.
   *
   * @param {string} username - Player username.
   * @returns {Promise<void>}
   * @async
   */
  async clearPlayerCache(username) {
    if (!username) return;
    for (const mode of Object.keys(RANKED_MODES)) {
      searchCache.delete(_buildCacheKey(username, mode));
    }
  }
};

/**
 * Builds the seasonal stats DTO exposed to consumers (frontend, API).
 *
 * activeDays is derived from history entries with matches > 0 to prevent
 * drift from the Redis counter, which is append-only and can desync when
 * corrupted or deleted entries are excluded from history post-write.
 *
 * @param {boolean} isTracked - Whether the player has automated sync enabled.
 * @param {Object|null} stats - The persistent stats object from Redis.
 * @returns {Object} The seasonal DTO.
 */
function _buildSeasonalDTO(isTracked, stats) {
  if (!isTracked || !stats) {
    return { isTracked: false, totalGain: 0, activeDays: 0, avgGain: 0, peak: { value: 0, date: 'N/A' }, peakWinRate: null, history: [] };
  }

  const activeDays = stats.history.filter(h => h.matches > 0).length || 1;
  const derivedTotalGain = stats.history.reduce((sum, h) => sum + (h.gain || 0), 0);

  return {
    isTracked: true,
    totalGain: derivedTotalGain,
    activeDays,
    avgGain: Math.round(derivedTotalGain / activeDays),
    peak: stats.peak,
    peakWinRate: stats.peakWinRate,
    history: stats.history
  };
}

module.exports = PlayerService;
