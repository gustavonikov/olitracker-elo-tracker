const CONFIG = require('../config/config');
const statsService = require('./statsService');
const { renderDashboard } = require('../views/adminDashboard');

// Local memory cache for settings to avoid hitting Redis on every single request
let localSettingsCache = null;
let lastCacheUpdate = 0;

/**
 * Fetches the current overlay refresh configuration.
 * Prioritizes Redis (Vercel KV) with fallback to hardcoded config.js.
 */
async function getOverlayConfig() {
  const now = Date.now();
  if (localSettingsCache && (now - lastCacheUpdate < 5000)) { // 5 seconds cache
    return localSettingsCache;
  }

  try {
    const res = await statsService.fetchKV(['HGETALL', 'config:overlay']);
    const raw = (res && res.json) ? (await res.json()).result : [];

    // Convert Redis HGETALL array to object
    const kvSettings = {};
    if (Array.isArray(raw)) {
      for (let i = 0; i < raw.length; i += 2) {
        const key = raw[i];
        const val = raw[i + 1];
        // Parse as number if it looks like one, otherwise keep as string
        kvSettings[key] = /^\d+$/.test(val) ? parseInt(val) : val;
      }
    }

    localSettingsCache = {
      min: kvSettings.min ?? CONFIG.OVERLAY.MIN_REFRESH,
      max: kvSettings.max ?? CONFIG.OVERLAY.MAX_REFRESH,
      allowedPlayers: kvSettings.allowedPlayers ? kvSettings.allowedPlayers.split(',') : ['nazctrl']
    };
    lastCacheUpdate = now;
    return localSettingsCache;
  } catch (err) {
    return {
      min: CONFIG.OVERLAY.MIN_REFRESH,
      max: CONFIG.OVERLAY.MAX_REFRESH,
      allowedPlayers: ['nazctrl']
    };
  }
}

/**
 * Updates the overlay configuration in Redis, including the allowlist.
 */
async function updateOverlayConfig(min, max, allowedPlayers) {
  if (typeof min === 'undefined' || typeof max === 'undefined') return false;

  // Normalize allowed players (clean spaces and lowercase)
  const list = allowedPlayers ? allowedPlayers.split(',').map(p => p.trim().toLowerCase()).filter(p => p).join(',') : 'nazctrl';

  try {
    await statsService.fetchKV(['HSET', 'config:overlay', 'min', min, 'max', max, 'allowedPlayers', list]);
    localSettingsCache = { min: parseInt(min), max: parseInt(max), allowedPlayers: list.split(',') };
    lastCacheUpdate = Date.now();
    return true;
  } catch (err) {
    return false;
  }
}

module.exports = {
  renderDashboard,
  getOverlayConfig,
  updateOverlayConfig
};
