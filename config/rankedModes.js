/**
 * Ranked Modes Registry — single source of truth for per-mode differences.
 *
 * Every consumer (apiAdapter, dataResolver, leaderboardService, controllers) reads from here.
 * Adding a new ranked mode = adding one entry; no branching code elsewhere.
 * See docs/features/reload-mode.md
 *
 * Notes:
 *  - rankingId: stable across playlist rotations (never filter by playlist_id).
 *  - snapshotKey: key inside payload.ranked_stats holding the LB-coherent ELO/placement.
 *    Reload uses underscores + `_build` (verified on live payloads, 2026-10-27).
 *  - lbKvKey: Redis String/JSON `{ data, timestamp }`, overwritten each cron run (bounded, no TTL).
 *  - unrealCap: highest LB rank considered when targeting "Next Rank" for unranked players.
 */

const DEFAULT_MODE = 'br';

const RANKED_MODES = Object.freeze({
  br: Object.freeze({
    rankingId: 'ranked-br-combined',
    snapshotKey: 'ranked-br-combined',
    lbApiUrl: 'https://olitracker.com/api/ranked/battle-royale',
    lbKvKey: 'leaderboard',
    lbCacheFile: 'leaderboard_cache.json',
    lbPages: 5, // 100 players per page → top 500
    unrealCap: 500
  }),
  reload: Object.freeze({
    rankingId: 'ranked-blastberry-combined',
    snapshotKey: 'ranked_blastberry_build',
    lbApiUrl: 'https://olitracker.com/api/ranked/reload',
    lbKvKey: 'leaderboard:reload',
    lbCacheFile: 'leaderboard_reload_cache.json',
    lbPages: 5,
    unrealCap: 500
  })
});

/**
 * Whether the given value is a registered ranked mode.
 *
 * @param {*} mode - Candidate mode (e.g. query param).
 * @returns {boolean} True only for registered keys.
 */
function isValidMode(mode) {
  return typeof mode === 'string' && Object.prototype.hasOwnProperty.call(RANKED_MODES, mode);
}

/**
 * Normalizes an untrusted mode value (lowercased) to a registered mode or the default.
 * Used where a bad value must degrade silently (e.g. OBS overlay URLs).
 *
 * @param {*} mode - Candidate mode.
 * @returns {string} A registered mode key.
 */
function normalizeMode(mode) {
  const candidate = typeof mode === 'string' ? mode.toLowerCase() : mode;
  return isValidMode(candidate) ? candidate : DEFAULT_MODE;
}

/**
 * Returns the registry entry for a mode, falling back to the default mode.
 *
 * @param {string} [mode=DEFAULT_MODE] - Registered mode key.
 * @returns {Object} Mode configuration.
 */
function getModeConfig(mode = DEFAULT_MODE) {
  return RANKED_MODES[normalizeMode(mode)];
}

module.exports = {
  DEFAULT_MODE,
  RANKED_MODES,
  isValidMode,
  normalizeMode,
  getModeConfig
};
