/**
 * SecurityService.js
 * Responsible for monitoring block rates and enforcing global lockdowns.
 * Acts as a "Circuit Breaker" to prevent IP banning when 403/429 errors occur.
 */

const statsService = require('./statsService');
const logger = require('../utils/logger');
const CONFIG = require('../config/config');

// State in-memory (per instance) to avoid Redis hits on every single request
let lockdownUntil = 0;
let lastCheckTime = 0;

const SecurityService = {
  /**
   * Checks if the system is currently in Lockdown mode.
   * Periodically verifies with Redis if any critical error bursts occurred.
   *
   * @returns {Promise<boolean>} True if lockdown is active.
   * @async
   */
  async isLockdownActive() {
    const now = Date.now();

    // 1. Check local memory first (Fast)
    if (lockdownUntil > now) return true;

    // 2. Throttle Redis checks (Only check Redis once every 2 minutes)
    if (now - lastCheckTime < 120000) return false;

    lastCheckTime = now;

    try {
      // 3. Analyze the 3 newest blocked-request logs (single LRANGE, not the full dashboard payload)
      const recentErrors = await statsService.getRecentErrors(3);

      if (recentErrors.length >= 3) {
        const newest = new Date(recentErrors[0].time).getTime();
        const second = new Date(recentErrors[1].time).getTime();
        const third  = new Date(recentErrors[2].time).getTime();

        // Time between errors = MAX(stealth_gap 12-22s, overlay_poll 50-100s).
        // With 1 streamer at 100s poll: 3 errors take ~300s → need 5min window.
        // With 5 streamers: errors come every 12-22s → 5min still catches instantly.
        const burstWindow = CONFIG.SECURITY.BURST_WINDOW_MS;
        const isRecentBurst = (now - newest) < burstWindow &&
                              (newest - second) < burstWindow &&
                              (second - third)  < burstWindow;

        if (isRecentBurst) {
          logger.error('[Security] 🚨 BURST OF CRITICAL ERRORS DETECTED. Entering Lockdown.');
          lockdownUntil = now + CONFIG.SECURITY.LOCKDOWN_DURATION_MS;
          return true;
        }
      }
    } catch {
      /* Silent fail - don't block during auth fails etc */
    }

    return false;
  },

  /**
   * Returns how many milliseconds are left for the current lockdown.
   *
   * @returns {number} Remaining time in milliseconds.
   */
  getLockdownRemaining() {
    return Math.max(0, lockdownUntil - Date.now());
  },

  /**
   * Manually clears the lockdown. Called from the Admin Dashboard.
   *
   * @returns {void}
   */
  resetLockdown() {
    lockdownUntil = 0;
    lastCheckTime = 0; // Force Redis re-check on next scrape attempt
    logger.info('[Security] 🔓 Lockdown manually reset by admin.');
  }
};

module.exports = SecurityService;
