/**
 * apiClient.js — Oli Tracker Stats API Client
 *
 * Fetches raw player stats from the official Oli Tracker JSON API.
 * Pure HTTP adapter — no business logic, no parsing, no caching.
 * Consumes httpClient for testability and future lib swappability.
 */

const httpClient = require('../../utils/httpClient');
const logger = require('../../utils/logger');
const CONFIG = require('../../config/config');

/**
 * Fetches the complete player stats payload for a given Epic ID.
 * Refined to use standard 'EpicID' terminology and include request source.
 *
 * @param {string} epicId - The player's Epic Games ID (32-char hex).
 * @param {string} source - The request origin (e.g., 'overlay', 'web').
 * @returns {Promise<Object>} Raw API payload (ranked_stats, match_history, etc.).
 * @throws {Error} Normalized HTTP error with `.status` property.
 * @async
 */
async function fetchPlayerStats(epicId, source = 'web') {
  const url = `${CONFIG.URLS.OLI_API_BASE}/stats/${epicId}`;

  logger.debug(`[api:stats] [${source.toUpperCase()}] Fetching player stats for EpicID: ${epicId}`);
  const { data } = await httpClient.get(url, { timeout: 12000 });

  return data;
}

module.exports = { fetchPlayerStats };
