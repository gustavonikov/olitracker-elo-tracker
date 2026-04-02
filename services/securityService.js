/**
 * SecurityService.js
 * Responsible for monitoring block rates and enforcing global lockdowns.
 * Acts as a "Circuit Breaker" to prevent IP banning when 403/429 errors occur.
 */

const statsService = require('./statsService');

// State in-memory (per instance) to avoid Redis hits on every single request
let lockdownUntil = 0;
let lastCheckTime = 0;

const SecurityService = {
  /**
   * Checks if the system is currently in Lockdown mode.
   * Periodically verifies with Redis if any critical error bursts occurred.
   */
  async isLockdownActive() {
    const now = Date.now();

    // 1. Check local memory first (Fast)
    if (lockdownUntil > now) return true;

    // 2. Throttle Redis checks (Only check Redis once every 2 minutes)
    if (now - lastCheckTime < 120000) return false;
    
    lastCheckTime = now;

    try {
      // 3. Analyze recent errors from Telemetry
      const stats = await statsService.getAllStats();
      const recentErrors = stats.recentErrors || [];
      
      if (recentErrors.length >= 2) {
        const newest = new Date(recentErrors[0].time).getTime();
        const oldest = new Date(recentErrors[recentErrors.length - 1].time).getTime();
        
        // If 2+ critical errors happened in less than 15 minutes, trigger panic
        const timeDiff = newest - oldest;
        const isRecent = (now - newest) < 15 * 60 * 1000;

        if (isRecent && (recentErrors.length >= 2)) {
          console.error('[Security] 🚨 BURST OF CRITICAL ERRORS DETECTED. Entering Lockdown.');
          lockdownUntil = now + 1800000; // 30 minutes of cooldown
          return true;
        }
      }
    } catch (err) {
      /* Silent fail - don't block during auth fails etc */
    }

    return false;
  },

  /**
   * Returns how many milliseconds are left for the current lockdown.
   */
  getLockdownRemaining() {
    return Math.max(0, lockdownUntil - Date.now());
  }
};

module.exports = SecurityService;
