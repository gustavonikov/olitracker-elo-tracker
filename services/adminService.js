const CONFIG = require('../config/config');
const kvStore = require('../utils/kvStore');
const { renderDashboard } = require('../views/adminDashboard');
const logger = require('../utils/logger');

// Local memory cache for settings to avoid hitting Redis on every single request
let localSettingsCache = null;
let lastCacheUpdate = 0;

/**
 * Returns the hardcoded default two-valve config.
 * Used as fallback when Redis is unavailable.
 *
 * @returns {Object} Default overlay config in two-valve shape.
 * @private
 */
function _getDefaultConfig() {
  return {
    api: {
      min: CONFIG.OVERLAY.API_MIN_REFRESH,
      max: CONFIG.OVERLAY.API_MAX_REFRESH,
      step: CONFIG.OVERLAY.CONCURRENCY_STEP
    },
    scraper: {
      min: CONFIG.OVERLAY.SCRAPER_MIN_REFRESH,
      max: CONFIG.OVERLAY.SCRAPER_MAX_REFRESH,
      step: CONFIG.OVERLAY.CONCURRENCY_STEP
    },
    allowedPlayers: [],
    hibernatedPlayers: [],
    concurrencyStep: CONFIG.OVERLAY.CONCURRENCY_STEP
  };
}

/**
 * Fetches the current overlay refresh configuration from Redis.
 * Implements a transparent on-the-fly migration from the legacy flat schema
 * (single valve: { min, max }) to the two-valve schema ({ api.min, scraper.min, ... }).
 *
 * Schema V1 (legacy): { min, max, concurrencyStep, allowedPlayers }
 * Schema V2 (current): { api.min, api.max, api.step, scraper.min, scraper.max, scraper.step, allowedPlayers }
 *
 * @returns {Promise<{api: Object, scraper: Object, allowedPlayers: string[], concurrencyStep: number}>}
 * @async
 */
async function getOverlayConfig() {
  const now = Date.now();
  if (localSettingsCache && (now - lastCacheUpdate < CONFIG.CACHE.ADMIN_CONFIG_CACHE_TTL)) {
    return localSettingsCache;
  }

  try {
    const raw = await kvStore.hgetall('config:overlay') || {};

    // Parse allowed players list (stored as comma-separated string)
    const rawAllowed = raw.allowedPlayers;
    const allowedPlayers = typeof rawAllowed === 'string'
      ? rawAllowed.split(',').map(n => n.trim().toLowerCase()).filter(Boolean)
      : Array.isArray(rawAllowed) ? rawAllowed.map(n => n.toLowerCase()) : [];

    // Parse hibernated players list (same format as allowedPlayers)
    const rawHibernated = raw.hibernatedPlayers;
    const hibernatedPlayers = typeof rawHibernated === 'string'
      ? rawHibernated.split(',').map(n => n.trim().toLowerCase()).filter(Boolean)
      : Array.isArray(rawHibernated) ? rawHibernated.map(n => n.toLowerCase()) : [];

    const concurrencyStep = parseFloat(raw.concurrencyStep ?? CONFIG.OVERLAY.CONCURRENCY_STEP);

    // --- MIGRATION LAYER: V1 → V2 (on-the-fly, zero-downtime) ---
    // V1 detection: has flat `min` key but no two-valve `api.min` key.
    const isLegacySchema = !raw['api.min'] && raw['min'] !== undefined;

    let api, scraper;

    if (isLegacySchema) {
      logger.warn('[AdminService] ⚠️ Legacy flat overlay schema detected. Migrating to two-valve and persisting V2...');
      // Old min/max become the API valve (generally aggressive values)
      api = {
        min: parseInt(raw.min ?? CONFIG.OVERLAY.API_MIN_REFRESH, 10),
        max: parseInt(raw.max ?? CONFIG.OVERLAY.API_MAX_REFRESH, 10),
        step: parseFloat(raw.concurrencyStep ?? CONFIG.OVERLAY.CONCURRENCY_STEP)
      };
      // Scraper valve gets conservative safe defaults
      scraper = {
        min: CONFIG.OVERLAY.SCRAPER_MIN_REFRESH,
        max: CONFIG.OVERLAY.SCRAPER_MAX_REFRESH,
        step: CONFIG.OVERLAY.CONCURRENCY_STEP
      };

      // Persist V2 to Redis (fire-and-forget) so next read finds V2 and skips migration.
      // Wrapped in Promise.resolve() to safely handle non-promise returns (e.g. mocks in tests).
      Promise.resolve(kvStore.run(['HSET', 'config:overlay',
        'api.min',      String(api.min),
        'api.max',      String(api.max),
        'api.step',     String(api.step),
        'scraper.min',  String(scraper.min),
        'scraper.max',  String(scraper.max),
        'scraper.step', String(scraper.step)
      ])).catch(err => logger.error(`[AdminService] V1→V2 migration write failed: ${err.message}`));
    } else {
      // V2 schema: read both valves directly
      api = {
        min: parseInt(raw['api.min'] ?? CONFIG.OVERLAY.API_MIN_REFRESH, 10),
        max: parseInt(raw['api.max'] ?? CONFIG.OVERLAY.API_MAX_REFRESH, 10),
        step: parseFloat(raw['api.step'] ?? CONFIG.OVERLAY.CONCURRENCY_STEP)
      };
      scraper = {
        min: parseInt(raw['scraper.min'] ?? CONFIG.OVERLAY.SCRAPER_MIN_REFRESH, 10),
        max: parseInt(raw['scraper.max'] ?? CONFIG.OVERLAY.SCRAPER_MAX_REFRESH, 10),
        step: parseFloat(raw['scraper.step'] ?? CONFIG.OVERLAY.CONCURRENCY_STEP)
      };
    }

    localSettingsCache = { api, scraper, allowedPlayers, hibernatedPlayers, concurrencyStep };
    lastCacheUpdate = Date.now();
    return localSettingsCache;

  } catch (err) {
    logger.error(`[AdminService] Settings fetch failed: ${err.message}`);
    return _getDefaultConfig();
  }
}

/**
 * Updates the two-valve overlay configuration in Redis.
 * All values are persisted as individual hash fields for atomic partial reads.
 *
 * @param {Object} params - Valve parameters from the admin form.
 * @param {number} params.apiMin - API valve minimum interval (ms).
 * @param {number} params.apiMax - API valve maximum interval (ms).
 * @param {number} params.apiStep - API valve concurrency step multiplier.
 * @param {number} params.scraperMin - Scraper valve minimum interval (ms).
 * @param {number} params.scraperMax - Scraper valve maximum interval (ms).
 * @param {number} params.scraperStep - Scraper valve concurrency step multiplier.
 * @param {string} params.allowedPlayers - Comma-separated player allowlist (preserves casing).
 * @param {string} params.hibernatedPlayers - Comma-separated list of force-hibernated players.
 * @returns {Promise<boolean>} True if update was successful.
 * @version 6.0 - Two-valve schema replacing single flat valve
 * @async
 */
async function updateOverlayConfig({ apiMin, apiMax, apiStep, scraperMin, scraperMax, scraperStep, allowedPlayers, hibernatedPlayers }) {
  if (typeof apiMin === 'undefined' || typeof scraperMin === 'undefined') return false;

  // [V5.4] Preserve original casing for visual UI (comparison still case-insensitive)
  const list = allowedPlayers
    ? allowedPlayers.split(',').map(p => p.trim()).filter(p => p).join(',')
    : '';

  const hibernatedList = hibernatedPlayers
    ? hibernatedPlayers.split(',').map(p => p.trim()).filter(p => p).join(',')
    : '';

  const aStep = parseFloat(apiStep) || CONFIG.OVERLAY.CONCURRENCY_STEP;
  const sStep = parseFloat(scraperStep) || CONFIG.OVERLAY.CONCURRENCY_STEP;

  try {
    await kvStore.run(['HSET', 'config:overlay',
      'api.min',          String(apiMin),
      'api.max',          String(apiMax),
      'api.step',         String(aStep),
      'scraper.min',      String(scraperMin),
      'scraper.max',      String(scraperMax),
      'scraper.step',     String(sStep),
      'allowedPlayers',   list,
      'hibernatedPlayers', hibernatedList,
      'concurrencyStep',  String(aStep) // Global step mirrors API step
    ]);

    // Invalidate local cache so next read picks up new values
    localSettingsCache = null;
    lastCacheUpdate = 0;

    logger.info(`[AdminService] ⚙️ Two-Valve Config Updated — API: [${apiMin/1000}s–${apiMax/1000}s] | Scraper: [${scraperMin/1000}s–${scraperMax/1000}s]`);
    return true;
  } catch (err) {
    logger.error(`[AdminService] updateOverlayConfig failed: ${err.message}`);
    return false;
  }
}

module.exports = {
  renderDashboard,
  getOverlayConfig,
  updateOverlayConfig
};
