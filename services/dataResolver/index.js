/**
 * Data Resolver — API Orchestrator
 *
 * Fetches data from the Oli Tracker JSON API only
 * (apiResolver → apiClient → apiAdapter → scraperTransformer).
 * The HTML scraper fallback was removed (blocked 100% by Cloudflare).
 *
 * Exposes:
 *   - fetchPlayerData(username, source, options) — player stats DTO
 *   - scrapeTopPlayers(source, mode)             — leaderboard via Oli REST API (/ranked/battle-royale or /ranked/reload)
 */

const transformer = require('./scraperTransformer');
const apiResolver = require('./apiResolver');
const apiClient = require('./apiClient');
const apiAdapter = require('./apiAdapter');
const statsService = require('../statsService');
const UserService = require('../userService');
const discordNotifier = require('../../utils/discordNotifier');
const AppError = require('../../utils/AppError');
const logger = require('../../utils/logger');
const Utils = require('../../utils/utils');
const CONFIG = require('../../config/config');
const { getModeConfig } = require('../../config/rankedModes');

const RETRY_DELAY_MS = 400;
const UPSTREAM_BODY_MAX_CHARS = 500;

const LEADERBOARD_TIMEOUT_MS = 8000;

/**
 * Fetches the ranked leaderboard (top 500 by default) from the Oli Tracker REST API.
 * Paginates sequentially across the mode's pages (100 players each) using the ?page= param.
 * Sequential (not parallel) to avoid burst patterns that could trigger anti-bot measures.
 * Returns the same shape as the previous scraper: { rank, name, elo }[].
 * URL and page count come from the ranked modes registry (config/rankedModes.js).
 *
 * @param {string} [source='cron'] - The origin of the request (e.g., 'cron', 'boot', 'manual').
 * @param {string} [mode='br'] - Ranked mode key ('br' | 'reload'). Unknown values fall back to 'br'.
 * @returns {Promise<Array<{ rank: number, name: string, elo: number }>>} Array of top players.
 * @async
 */
async function scrapeTopPlayers(source = 'cron', mode = 'br') {
  const allPlayers = [];
  const { lbApiUrl, lbPages } = getModeConfig(mode);

  for (let page = 1; page <= lbPages; page++) {
    try {
      const url = `${lbApiUrl}?page=${page}`;
      const response = await fetch(url, { signal: AbortSignal.timeout(LEADERBOARD_TIMEOUT_MS) });

      if (!response.ok) {
        logger.warn(`[LeaderboardService] Page ${page} returned HTTP ${response.status} — stopping pagination early.`);
        break;
      }

      const data = await response.json();

      if (!Array.isArray(data) || data.length === 0) {
        logger.warn(`[LeaderboardService] Page ${page} returned empty — stopping early.`);
        break;
      }

      for (const item of data) {
        // Guard: Oli API occasionally returns entries with null/missing username
        // (deleted or anonymous players). Skip them to prevent downstream crashes.
        if (!item.username) continue;
        allPlayers.push({ rank: item.rank, name: item.username, elo: item.elo });
      }

      logger.debug(`[LeaderboardService] Page ${page}/${lbPages} fetched (${data.length} players) [mode: ${mode}].`);
    } catch (err) {
      logger.error(`[LeaderboardService] API fetch failed on page ${page}: ${err.message}`);
      if (allPlayers.length > 0) {
        break;
      }
      throw err;
    }
  }

  await statsService.recordDataFetch(source, 'leaderboard', null, 'api');
  return allPlayers;
}

/**
 * Retrieves the pre-seeded epicId for a registered player from auth:users.
 * Returns null if the player is anonymous or hasn't been seeded yet.
 *
 * Source of truth: auth:users[username].epicId (persisted at registration or by seed endpoint).
 * Fallback (Step 2): tracker:epicid:map via apiResolver.fetchEpicId.
 *
 * @param {string} username - Lowercase Epic/game username (playerName).
 * @returns {Promise<string|null>} The epicId or null.
 * @private
 */
async function _getPersistedEpicId(username) {
  try {
    return await UserService.getEpicIdByPlayerName(username);
  } catch {
    return null;
  }
}

/**
 * Wraps an upstream (Oli API) error into an AppError, preserving the raw upstream
 * status and response body so controllers/logs can expose the real failure cause.
 * Transient upstream failures (408/429/5xx) are exposed to clients as 503.
 * Dispatches a throttled Discord webhook alert for critical API outages.
 *
 * @param {Error & { status?: number, body?: string }} err - Error thrown by apiClient/apiResolver.
 * @param {string} context - Short label of the failing step (e.g., 'stats', 'search').
 * @param {string} [identifier='unknown'] - Player username or Epic ID associated with the request.
 * @returns {AppError} Normalized error with upstreamStatus, upstreamBody and upstreamStep.
 * @private
 */
async function _toUpstreamError(err, context, identifier = 'unknown') {
  const upstreamStatus = err.status ?? null;
  const isTransient = upstreamStatus === 408 || upstreamStatus === 429 || (upstreamStatus >= 500 && upstreamStatus < 600);
  const status = isTransient ? 503 : (upstreamStatus || 500);
  const upstreamBody = typeof err.body === 'string' && err.body
    ? err.body.slice(0, UPSTREAM_BODY_MAX_CHARS)
    : null;

  logger.warn(`[Oli API] ${context} failed (status: ${upstreamStatus ?? 'n/a'}): ${err.message}${upstreamBody ? ` | body: ${upstreamBody}` : ''}`);

  // Alert Discord on outages: 5xx, 429, 403 or network failure (skip 404 user not found)
  const isCritical = upstreamStatus !== 404 && (isTransient || upstreamStatus === 403 || !upstreamStatus);
  if (isCritical) {
    await discordNotifier.notifyApiFailure({
      identifier,
      status: upstreamStatus,
      step: context,
      detail: upstreamBody || err.message
    });
  }

  return new AppError(status, err.message || 'Oli Tracker API error', {
    upstreamStatus,
    upstreamBody,
    upstreamStep: context
  });
}

/**
 * Fetches stats with a single fast retry for rate-limit/server errors (429/5xx).
 * Timeouts (408) are NOT retried to stay within the serverless function time budget.
 *
 * @param {string} epicId - Resolved Epic ID.
 * @param {string} source - Request origin.
 * @returns {Promise<Object>} Raw API payload.
 * @throws {Error} The last upstream error if both attempts fail.
 * @private
 */
async function _fetchStatsWithRetry(epicId, source) {
  try {
    return await apiClient.fetchPlayerStats(epicId, source);
  } catch (err) {
    const isRetryable = err.status === 429 || (err.status >= 500 && err.status < 600);
    if (!isRetryable) throw err;
    logger.warn(`[Oli API] stats returned ${err.status} for ${epicId}, retrying once in ${RETRY_DELAY_MS}ms.`);
    await new Promise(r => setTimeout(r, RETRY_DELAY_MS));
    return apiClient.fetchPlayerStats(epicId, source);
  }
}

/**
 * Fetches player ELO data and match history from the Oli Tracker API.
 *
 * Resolution order:
 *   0. UUID Fast-Path: if username IS a 32-char epicId, go directly to Oli Stats API (Zero-Redis-Tax)
 *   1. Registered players: epicId read from auth:users (pre-seeded at registration)
 *   2. Anonymous players: epicId resolved via global Redis Hash map → /api/search?name= (persisted on hit)
 *   3. API stats call (1 quick retry on 429/5xx)
 *   4. Any failure → AppError with upstreamStatus/upstreamBody/upstreamStep from Oli
 *
 * @param {string} username - The Epic Games username OR a 32-char epicId UUID.
 * @param {string} [source='web'] - The request origin ('overlay', 'web', 'cron', etc.).
 * @param {{ bridgeElo?: number|null, mode?: string }} [options={}] - Optional ELO bridge and ranked mode ('br' | 'reload').
 * @returns {Promise<Object>} Transformed player DTO.
 * @throws {AppError} With upstream error details when the Oli API fails.
 * @async
 */
async function fetchPlayerData(username, source = 'web', options = {}) {
  const { bridgeElo, mode = 'br' } = options;
  const isFastPath = Utils.isEpicId(username);
  let epicId;

  if (isFastPath) {
    // [V6.1] EpicID Fast-Path: We skip resolution because we already have the target ID.
    epicId = username.toLowerCase();
    logger.debug(`[api:stats] ⚡ EpicID Fast-Path match for: ${epicId}`);
  } else {
    // Step 1: Attempt to read pre-seeded epicId (registered players only)
    epicId = await _getPersistedEpicId(username);

    // Step 2: Anonymous players — resolve epicId via global map or Oli Search
    if (!epicId) {
      try {
        epicId = await apiResolver.fetchEpicId(username);
      } catch (searchErr) {
        throw await _toUpstreamError(searchErr, 'search', username);
      }
    }
  }

  // Step 3: API stats call
  let payload;
  try {
    payload = await _fetchStatsWithRetry(epicId, source);
  } catch (apiErr) {
    throw await _toUpstreamError(apiErr, 'stats', username);
  }

  const displayName = isFastPath ? (payload.cached_username || epicId) : username;
  await statsService.recordDataFetch(source, 'player', displayName, 'api');
  logger.debug(`[API] ✅ Hit for '${displayName}' (epicId: ${epicId})`);

  const adapted = apiAdapter.adaptToDayBuckets(
    payload,
    `${CONFIG.URLS.PLAYER_STATS}${encodeURIComponent(payload.cached_username || displayName)}?timestamp=seasonal&group=ranked`,
    mode
  );
  const result = transformer.transformPlayerData(adapted, { bridgeElo });
  result._epicId = epicId; // Propagated for overlay link generation (frontend uses LAST_PLAYER_DATA.epicId)
  return result;
}

module.exports = {
  fetchPlayerData,
  scrapeTopPlayers
};
