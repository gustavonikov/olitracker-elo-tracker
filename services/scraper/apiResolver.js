/**
 * apiResolver.js — Epic ID Resolver
 *
 * Responsible for resolving a player's Epic Games ID (epicId) from their username
 * via the Oli Tracker public search API. Also provides a one-shot persistence hook
 * used during user registration (upsertUser) to pre-seed epicId into player:stats.
 *
 * Two distinct flows:
 *   - Anonymous players: fetchEpicId (ephemeral, never persisted)
 *   - Registered players: fetchAndPersistEpicId (persisted in player:stats)
 */

const httpClient = require('../../utils/httpClient');
const kvStore = require('../../utils/kvStore');
const AppError = require('../../utils/AppError');
const logger = require('../../utils/logger');
const CONFIG = require('../../config/config');

/**
 * Resolves the Epic Games ID for a given username via the Oli Tracker search API.
 * Does NOT persist anything — ephemeral by design.
 *
 * @param {string} username - The Epic Games username to resolve.
 * @returns {Promise<string>} The resolved epicId.
 * @throws {AppError} 404 if player not found, or re-throws HTTP errors.
 * @async
 */
async function fetchEpicId(username) {
  const url = `${CONFIG.URLS.OLI_API_BASE}/search?name=${encodeURIComponent(username)}`;

  const { data } = await httpClient.get(url);

  if (!Array.isArray(data) || data.length === 0) {
    throw new AppError(404, `Player '${username}' not found in Oli Tracker.`);
  }

  const epicId = data[0].id;
  logger.info(`[ApiResolver] Resolved epicId for '${username}': ${epicId}`);
  return epicId;
}

/**
 * Resolves the epicId for a registered player and persists it into their
 * player:stats Redis entry. Called once during user registration (upsertUser).
 *
 * IMPORTANT: Non-destructive — merges epicId into existing stats without
 * overwriting other fields (totalGain, history, etc.).
 *
 * @param {string} playerName - The Fortnite/Epic name linked to the account.
 * @returns {Promise<string>} The resolved and persisted epicId.
 * @throws {AppError|Error} If resolution or persistence fails.
 * @async
 */
async function fetchAndPersistEpicId(playerName) {
  const epicId = await fetchEpicId(playerName);

  const key = `player:stats:${playerName.toLowerCase()}`;
  const existing = await kvStore.get(key);

  const stats = existing
    ? (typeof existing === 'string' ? JSON.parse(existing) : existing)
    : {};

  stats.epicId = epicId;
  await kvStore.set(key, stats);

  logger.info(`[ApiResolver] epicId '${epicId}' persisted for player '${playerName}'.`);
  return epicId;
}

module.exports = { fetchEpicId, fetchAndPersistEpicId };
