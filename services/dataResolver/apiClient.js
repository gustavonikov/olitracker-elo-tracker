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

  try {
    const { data } = await httpClient.get(url, { timeout: 8000 });
    return data;
  } catch (err) {
    // Detect Oli Tracker maintenance window: API returns 400 with a season-update message.
    // Replace the raw technical message with a user-friendly one before propagating.
    // Status stays 400 (non-retriable) — no scraper attempt, clean propagation.
    if (err.status === 400 && err.body) {
      try {
        const body = JSON.parse(err.body);
        if (typeof body.error === 'string' && body.error.toLowerCase().includes('updating')) {
          logger.warn(`[api:stats] Oli Tracker maintenance detected: "${body.error}"`);
          err.message = 'Oli Tracker is updating for a new Fortnite season. Try again in a few minutes.';
        }
      } catch { /* JSON parse failed — fall through with original message */ }
    }
    throw err;
  }
}

module.exports = { fetchPlayerStats };
