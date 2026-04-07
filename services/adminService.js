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
 */
async function getOverlayConfig() {
  const now = Date.now();
  if (localSettingsCache && (now - lastCacheUpdate < 60000)) { // 60 seconds cache (V4.1 Redis Tax Reduction)
    return localSettingsCache;
  }

  try {
    const raw = await kvStore.hgetall('config:overlay') || [];

    // Convert Redis HGETALL array to object
    const kvSettings = {};
    if (Array.isArray(raw)) {
      for (let i = 0; i < raw.length; i += 2) {
        const key = raw[i];
        const val = raw[i + 1];
        // Parse as number if it looks like one (including decimals), otherwise keep as string
        kvSettings[key] = /^-?\d+(\.\d+)?$/.test(val) ? parseFloat(val) : val;
      }
    }

    localSettingsCache = {
      min: kvSettings.min ?? CONFIG.OVERLAY.MIN_REFRESH,
      max: kvSettings.max ?? CONFIG.OVERLAY.MAX_REFRESH,
      concurrencyStep: kvSettings.concurrencyStep ?? CONFIG.OVERLAY.CONCURRENCY_STEP,
      allowedPlayers: kvSettings.allowedPlayers ? kvSettings.allowedPlayers.split(',') : []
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
 */
async function updateOverlayConfig(min, max, allowedPlayers, concurrencyStep) {
  if (typeof min === 'undefined' || typeof max === 'undefined') return false;

  // Normalize allowed players
  const list = allowedPlayers ? allowedPlayers.split(',').map(p => p.trim().toLowerCase()).filter(p => p).join(',') : '';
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
