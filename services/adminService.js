const CONFIG = require('../config/config');
const kvStore = require('../utils/kvStore');
const { renderDashboard } = require('../views/adminDashboard');
const logger = require('../utils/logger');

// Local memory cache for settings to avoid hitting Redis on every single request
let localSettingsCache = null;
let lastCacheUpdate = 0;

/**
 * Fetches the current overlay refresh configuration.
 * Prioritizes Redis (Vercel KV) with fallback to hardcoded config.js.
 * 
 * @returns {Promise<Object>} The overlay configuration object.
 * @async
 */
async function getOverlayConfig() {
  const now = Date.now();
  if (localSettingsCache && (now - lastCacheUpdate < 60000)) { // 60 seconds cache (V4.1 Redis Tax Reduction)
    return localSettingsCache;
  }

  try {
    const raw = await kvStore.hgetall('config:overlay') || [];

    const kvSettings = raw || {};
    const rawAllowed = kvSettings.allowedPlayers;

    localSettingsCache = {
      min: parseInt(kvSettings.min ?? CONFIG.OVERLAY.MIN_REFRESH, 10),
      max: parseInt(kvSettings.max ?? CONFIG.OVERLAY.MAX_REFRESH, 10),
      concurrencyStep: parseFloat(kvSettings.concurrencyStep ?? CONFIG.OVERLAY.CONCURRENCY_STEP),
      allowedPlayers: typeof rawAllowed === 'string'
        ? rawAllowed.split(',').map(n => n.trim().toLowerCase()).filter(Boolean)
        : Array.isArray(rawAllowed) ? rawAllowed.map(n => n.toLowerCase()) : []
    };
    lastCacheUpdate = Date.now();
    return localSettingsCache;
  } catch (err) {
    logger.error(`[AdminService] Settings fetch failed: ${err.message}`);
    return {
      min: CONFIG.OVERLAY.MIN_REFRESH,
      max: CONFIG.OVERLAY.MAX_REFRESH,
      concurrencyStep: CONFIG.OVERLAY.CONCURRENCY_STEP,
      allowedPlayers: []
    };
  }
}

/**
 * Updates the overlay configuration in Redis, including the allowlist.
 * 
 * @param {number|string} min - Minimum refresh interval in ms.
 * @param {number|string} max - Maximum refresh interval in ms.
 * @param {string} allowedPlayers - Comma-separated list of trackable players (preserves casing).
 * @param {number|string} concurrencyStep - Scaling factor for concurrent users.
 * @returns {Promise<boolean>} True if update was successful.
 * @version 5.4 - Removed forced lowercase for better UI consistency
 * @async
 */
async function updateOverlayConfig(min, max, allowedPlayers, concurrencyStep) {
  if (typeof min === 'undefined' || typeof max === 'undefined') return false;

  // [V5.4] Preserve original casing for visual UI (comparison still case-insensitive)
  const list = allowedPlayers ? allowedPlayers.split(',').map(p => p.trim()).filter(p => p).join(',') : '';
  const step = parseFloat(concurrencyStep) || CONFIG.OVERLAY.CONCURRENCY_STEP;

  try {
    await kvStore.run(['HSET', 'config:overlay',
      'min', min,
      'max', max,
      'allowedPlayers', list,
      'concurrencyStep', step
    ]);

    localSettingsCache = {
      min: parseInt(min),
      max: parseInt(max),
      concurrencyStep: step,
      allowedPlayers: list.split(',')
    };
    lastCacheUpdate = Date.now();
    return true;
  } catch {
    return false;
  }
}

module.exports = {
  renderDashboard,
  getOverlayConfig,
  updateOverlayConfig
};
