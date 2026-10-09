/**
 * Scraper — Strategy Orchestrator
 *
 * Coordinates data fetching using a two-path Strategy Pattern:
 *   1. PRIMARY:  Oli Tracker JSON API (apiResolver → apiClient → apiAdapter)
 *   2. FALLBACK: HTML Scraping (scraperFetcher → scraperParser)
 *
 * Both paths feed into the same immutable scraperTransformer,
 * which produces the single canonical DayBuckets → Final DTO shape.
 *
 * Exposes:
 *   - fetchPlayerData(username, source) — renamed from scrapePlayerElo
 *   - scrapeTopPlayers(source)          — leaderboard via Oli REST API (/ranked/battle-royale)
 *   - __injectMockInstance()            — test compatibility shim
 */

const fetcher = require('./scraperFetcher');
const parser = require('./scraperParser');
const transformer = require('./scraperTransformer');
const apiResolver = require('./apiResolver');
const apiClient = require('./apiClient');
const apiAdapter = require('./apiAdapter');
const statsService = require('../statsService');
const UserService = require('../userService');
const securityService = require('../securityService');
const AppError = require('../../utils/AppError');
const logger = require('../../utils/logger');
const Utils = require('../../utils/utils');
const CONFIG = require('../../config/config');

/**
 * INTERNAL USE ONLY (Testing): Forwards mock injection to the fetcher.
 * Keeps backward-compatibility with the existing test suite.
 *
 * @param {Function} instance - The mock instance to inject.
 * @returns {void}
 */
function __injectMockInstance(instance) {
  fetcher.__injectMockInstance(instance);
}

const LEADERBOARD_API_URL = 'https://olitracker.com/api/ranked/battle-royale';
const LEADERBOARD_TIMEOUT_MS = 8000;
const LEADERBOARD_PAGES = 5; // 100 players per page → top 500

/**
 * Fetches the top-500 leaderboard from the Oli Tracker REST API.
 * Paginates sequentially across 5 pages (100 players each) using the ?page= param.
 * Sequential (not parallel) to avoid burst patterns that could trigger anti-bot measures.
 * Returns the same shape as the previous scraper: { rank, name, elo }[].
 *
 * @param {string} [source='cron'] - The origin of the request (e.g., 'cron', 'boot', 'manual').
 * @returns {Promise<Array<{ rank: number, name: string, elo: number }>>} Array of top players.
 * @async
 */
async function scrapeTopPlayers(source = 'cron') {
  const allPlayers = [];

  for (let page = 1; page <= LEADERBOARD_PAGES; page++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), LEADERBOARD_TIMEOUT_MS);

    try {
      const url = `${LEADERBOARD_API_URL}?page=${page}`;
      const response = await fetch(url, { signal: controller.signal });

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

      logger.debug(`[LeaderboardService] Page ${page}/${LEADERBOARD_PAGES} fetched (${data.length} players).`);
    } catch (err) {
      logger.error(`[LeaderboardService] API fetch failed on page ${page}: ${err.message}`);
      if (allPlayers.length > 0) {
        break;
      }
      throw err;
    } finally {
      clearTimeout(timer);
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
 * Executes the HTML scraper fallback path.
 * Blocked during lockdown to protect against IP banning.
 *
 * @param {string} username - Epic username to scrape.
 * @param {string} source - Request origin.
 * @param {number|null} [bridgeElo=null] - Optional ELO bridge forwarded from playerService.
 *   Ensures the scraper fallback path has the same bridge context as the API primary path.
 * @returns {Promise<Object>} Transformed player data.
 * @private
 */
async function _useScraper(username, source, bridgeElo = null) {
  const isLockdown = await securityService.isLockdownActive();
  if (isLockdown) {
    const remainingMS = securityService.getLockdownRemaining();
    throw new AppError(503, 'Server in Emergency Lockdown.', { isLockdown: true, retryAfter: remainingMS });
  }

  logger.debug(`[Scraper] 🔄 Fallback path for '${username}'`);
  const { html, finalUrl } = await fetcher.fetchPlayerPage(username);
  await statsService.recordDataFetch(source, 'player', username, 'scraper');
  const parsed = parser.parsePlayerPage(html, username);
  return transformer.transformPlayerData({ ...parsed, url: finalUrl }, { bridgeElo });
}

/**
 * Fetches player ELO data and match history using a multi-path Strategy Pattern.
 *
 * Strategy resolution order:
 *   0. UUID Fast-Path: if username IS a 32-char epicId, go directly to Oli Stats API (Zero-Redis-Tax)
 *   1. Registered players: epicId read from player:stats (pre-seeded at registration)
 *   2. Anonymous players: epicId resolved via global Redis Hash map → /api/search?name= (persisted on hit)
 *   3. API success → result._usedFallback = false
 *   4. API failure (429/5xx) → silent fallback to scraper → result._usedFallback = true
 *   5. Both paths fail → throws normalized AppError
 *
 * @param {string} username - The Epic Games username OR a 32-char epicId UUID.
 * @param {string} [source='web'] - The request origin ('overlay', 'web', 'cron', etc.).
 * @returns {Promise<Object>} Transformed player DTO with _usedFallback flag.
 * @throws {AppError} If both API and scraper paths are unavailable.
 * @async
 */
async function fetchPlayerData(username, source = 'web', options = {}) {
  const { bridgeElo, fallbackUsername } = options;
  if (Utils.isEpicId(username)) {
    const epicId = username.toLowerCase();
    try {

      // [V6.1] EpicID Fast-Path: We skip resolution because we already have the target ID.
      logger.debug(`[api:stats] ⚡ EpicID Fast-Path match for: ${epicId}`);

      const payload = await apiClient.fetchPlayerStats(epicId, source);

      const displayName = payload.cached_username || epicId;
      await statsService.recordDataFetch(source, 'player', displayName, 'api');

      const adapted = apiAdapter.adaptToDayBuckets(
        payload,
        `${CONFIG.URLS.PLAYER_STATS}${encodeURIComponent(displayName)}?timestamp=seasonal&group=ranked`
      );
      const result = transformer.transformPlayerData(adapted, { bridgeElo });
      result._usedFallback = false;
      result._epicId = epicId;
      return result;
    } catch (apiErr) {
      const isRetriable = apiErr.status === 408 || apiErr.status === 429 || (apiErr.status >= 500 && apiErr.status < 600);
      if (isRetriable && fallbackUsername) {
        logger.warn(`[api:stats] ⚠️ Fast-Path API failed for ${epicId} (status: ${apiErr.status ?? 'n/a'}, reason: ${apiErr.message}). Triggering Zero-Redis Fallback for '${fallbackUsername}'...`);
        try {
          const data = await _useScraper(fallbackUsername, source, bridgeElo);
          data._usedFallback = true;
          data._epicId = epicId;
          return data;
        } catch (scraperErr) {
          if (scraperErr.isLockdown) throw scraperErr;
          // Normalize 403 (Cloudflare anti-bot challenge) to 503 — it is a transient external block,
          // not an authorization error. Propagating 403 raw would permanently kill the overlay loop.
          const normalizedStatus = scraperErr.status === 403 ? 503 : (scraperErr.status || 503);
          throw new AppError(
            normalizedStatus,
            `Both API and scraper failed for fallback '${fallbackUsername}'. [api: ${apiErr.status ?? 'n/a'} ${apiErr.message}] [scraper: ${scraperErr.status ?? 'n/a'} ${scraperErr.message}]`,
            { apiStatus: apiErr.status, scraperStatus: scraperErr.status }
          );
        }
      } else if (isRetriable) {
        // Can't scrape without a username — just rethrow for UUID path
        throw new AppError(503, `API unavailable for epicId '${username}'.`);
      }
      throw new AppError(apiErr.status || 500, apiErr.message);
    }
  }

  // Step 1: Attempt to read pre-seeded epicId (registered players only)
  let epicId = await _getPersistedEpicId(username);

  // Step 2: Anonymous players — resolve epicId via global map or Oli Search
  if (!epicId) {
    try {
      epicId = await apiResolver.fetchEpicId(username);
    } catch (searchErr) {
      // Search itself failed (404 or network error) — use scraper as last resort
      logger.warn(`[Strategy] Search failed for '${username}' (${searchErr.status || searchErr.message}), routing to scraper.`);
      try {
        const data = await _useScraper(username, source, bridgeElo);
        data._usedFallback = true;
        return data;
      } catch (scraperErr) {
        if (scraperErr.isLockdown) throw scraperErr;
        // Normalize 403 (Cloudflare anti-bot challenge) to 503 — transient external block.
        const normalizedStatus = scraperErr.status === 403 ? 503 : (scraperErr.status || 503);
        throw new AppError(normalizedStatus, scraperErr.message);
      }
    }
  }

  // Step 3: Try the API path (primary strategy)
  try {
    const payload = await apiClient.fetchPlayerStats(epicId, source);
    await statsService.recordDataFetch(source, 'player', username, 'api');
    logger.debug(`[API] ✅ Hit for '${username}' (epicId: ${epicId})`);

    const adapted = apiAdapter.adaptToDayBuckets(
      payload,
      `${CONFIG.URLS.PLAYER_STATS}${encodeURIComponent(payload.cached_username || username)}?timestamp=seasonal&group=ranked`
    );
    const result = transformer.transformPlayerData(adapted, { bridgeElo });
    result._usedFallback = false;
    result._epicId = epicId; // Propagated for overlay link generation (frontend uses LAST_PLAYER_DATA.epicId)
    return result;

  } catch (apiErr) {
    // Step 4: Retriable API errors → silent fallback to scraper
    // 408 = timeout (set by httpClient on AbortError) — treat as retriable
    const isRetriable = apiErr.status === 408 || apiErr.status === 429 || (apiErr.status >= 500 && apiErr.status < 600);

    if (isRetriable) {
      logger.warn(`[Strategy] API failed (${apiErr.status}: ${apiErr.message}) for '${username}', falling back to scraper.`);
      try {
        const data = await _useScraper(username, source, bridgeElo);
        data._usedFallback = true;
        return data;
      } catch (scraperErr) {
        if (scraperErr.isLockdown) throw scraperErr;
        // Normalize 403 (Cloudflare anti-bot challenge) to 503 — transient external block.
        const normalizedStatus = scraperErr.status === 403 ? 503 : (scraperErr.status || 503);
        throw new AppError(
          normalizedStatus,
          `Both API and scraper failed for '${username}'. [api: ${apiErr.status ?? 'n/a'} ${apiErr.message}] [scraper: ${scraperErr.status ?? 'n/a'} ${scraperErr.message}]`,
          { apiStatus: apiErr.status, scraperStatus: scraperErr.status }
        );
      }
    }

    // Non-retriable errors (404, 400) — normalize and rethrow
    throw new AppError(apiErr.status || 500, apiErr.message || `API error for '${username}'`);
  }
}

module.exports = {
  fetchPlayerData,
  scrapeTopPlayers,
  __injectMockInstance
};
