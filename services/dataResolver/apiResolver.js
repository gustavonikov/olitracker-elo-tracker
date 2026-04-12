/**
 * apiResolver.js — Epic ID Resolver
 *
 * Responsible for resolving a player's Epic Games ID (epicId) from their username
 * via the Oli Tracker public search API. Also provides a one-shot persistence hook
 * used during user registration (upsertUser) to pre-seed epicId into auth:users.
 *
 * Two distinct flows:
 *   - Anonymous players: fetchEpicId (ephemeral look-up, cached in global map)
 *   - Registered players: fetchAndPersistEpicId (persisted in auth:users[username].epicId + global map)
 *
 * Global Dictionary (Zero-Oli-Search-Tax):
 *   Redis Hash 'tracker:epicid:map' { username -> epicId }
 *   - HGET on every lookup (one command, ~2ms) instead of hitting Oli Search API (400ms+)
 *   - HSET on first resolution to populate the map for future calls
 */

const httpClient = require('../../utils/httpClient');
const kvStore = require('../../utils/kvStore');
const AppError = require('../../utils/AppError');
const logger = require('../../utils/logger');
const CONFIG = require('../../config/config');
const UserService = require('../userService');

const EPICID_MAP_KEY = 'tracker:epicid:map';

const EPIC_ID_REGEX = /^[0-9a-f]{32}$/i;

/**
 * Looks up the epicId from the global Redis hash map (Zero-KV-overhead path).
 * Validates the cached value is a 32-char hex UUID before returning it.
 * Stale, empty, or malformed cache entries are ignored — forcing a fresh API resolution.
 *
 * @param {string} username - Lowercase Epic username.
 * @returns {Promise<string|null>}
 * @private
 */
async function _getFromMap(username) {
  try {
    const id = await kvStore.hget(EPICID_MAP_KEY, username.toLowerCase());
    if (!id || !EPIC_ID_REGEX.test(id)) return null; // Ignore stale/malformed cache entries
    return id;
  } catch {
    return null;
  }
}

/**
 * Saves a resolved epicId to the global Redis hash map for future lookups.
 * @param {string} username - Lowercase Epic username.
 * @param {string} epicId - The resolved Epic Games UUID.
 * @private
 */
async function _saveToMap(username, epicId) {
  try {
    await kvStore.hset(EPICID_MAP_KEY, username.toLowerCase(), epicId);
  } catch (err) {
    logger.warn(`[ApiResolver] Failed to save epicId map for '${username}': ${err.message}`);
  }
}

/**
 * Resolves the Epic Games ID for a given username.
 *
 * Resolution order:
 *   1. Global Redis Hash map (tracker:epicid:map) — Zero Oli Search cost
 *   2. Oli Tracker /search?name= API — populates map on first hit
 *
 * @param {string} username - The Epic Games username to resolve.
 * @returns {Promise<string>} The resolved epicId.
 * @throws {AppError} 404 if player not found, or re-throws HTTP errors.
 * @async
 */
async function fetchEpicId(username) {
  const lowerName = username.toLowerCase();

  // Step 1: Check global map first (saves a full HTTP round-trip to Oli)
  const cached = await _getFromMap(lowerName);
  if (cached) {
    logger.info(`[ApiResolver] 🗺️ Map hit for '${lowerName}': ${cached}`);
    return cached;
  }

  // Step 2: Resolve via Oli Search API
  const url = `${CONFIG.URLS.OLI_API_BASE}/search?name=${encodeURIComponent(username)}`;
  const { data } = await httpClient.get(url);

  if (!Array.isArray(data) || data.length === 0) {
    throw new AppError(404, `Player '${username}' not found in Oli Tracker.`);
  }

  // Exact name match — prevents accepting a fuzzy result for a different player.
  const result = data[0];
  const resolvedName = result.username || '';
  if (resolvedName.toLowerCase() !== username.toLowerCase()) {
    throw new AppError(404, `Player '${username}' not found in Oli Tracker (closest match: '${resolvedName}').`);
  }

  const epicId = result.id;

  // Validate epicId format — ensures Oli returned a real UUID, not garbage.
  if (!epicId || !EPIC_ID_REGEX.test(epicId)) {
    throw new AppError(500, `Oli Tracker returned invalid epicId for '${username}': '${epicId}'.`);
  }

  logger.info(`[ApiResolver] Resolved epicId for '${username}': ${epicId}`);

  // Populate map for all future lookups (web search, cron, etc.)
  await _saveToMap(lowerName, epicId);

  return epicId;
}

/**
 * Resolves the epicId for a registered player and persists it into auth:users.
 * Called once during user registration (upsertUser) and by the seed-epic-ids endpoint.
 *
 * Persistence target: auth:users[username].epicId (via UserService.persistEpicId).
 * Global cache:       tracker:epicid:map (via fetchEpicId → _saveToMap).
 *
 * @param {string} playerName - The Fortnite/Epic game name linked to the account.
 * @param {string} username - The auth username (key in auth:users HASH).
 * @returns {Promise<string>} The resolved and persisted epicId.
 * @throws {AppError|Error} If resolution or persistence fails.
 * @async
 */
async function fetchAndPersistEpicId(playerName, username) {
  const epicId = await fetchEpicId(playerName); // Resolves + saves to tracker:epicid:map

  // Persist into the user object (auth:users), not player:stats
  await UserService.persistEpicId(username, epicId);

  logger.info(`[ApiResolver] epicId '${epicId}' persisted in auth:users for user '${username}' (player: '${playerName}').`);
  return epicId;
}

module.exports = { fetchEpicId, fetchAndPersistEpicId };
