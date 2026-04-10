const statsService = require('./statsService');
const logger = require('../utils/logger');

/**
 * RadarService.js
 * 
 * Centralizes the complex business logic for the History Radar (VIP) feature.
 * Following SOLID principles by separating synchronization/pruning from data fetching.
 */
const RadarService = {

  /**
   * Evaluates the Radar (VIP) status for a player during synchronization.
   * Handles 30-day discrete window checkpoints, renewals, and pruning.
   * 
   * @param {string} username - The epic username.
   * @param {Object} persistentStats - The current persistent stats object.
   * @param {string} source - The source of the request (e.g., 'cron', 'web').
   * @param {boolean} [isAlreadyTracked=true] - Current tracking status.
   * @returns {Promise<{isDirty: boolean, isTracked: boolean}>} Object indicating if stats are dirty and if player remains tracked.
   * @async
   */
  async handleSync(username, persistentStats, source, isAlreadyTracked = true) {
    const now = Date.now();
    let isTracked = isAlreadyTracked;
    let isDirty = false;

    if (!isTracked) return { isDirty, isTracked: false };

    // --- 🎯 DISCRETE CHECKPOINT SYSTEM (V2.1 - Site Activity Based) ---
    const windowDays = 30;
    const gracePeriodMS = windowDays * 24 * 60 * 60 * 1000;
    let activationTS = persistentStats.activationTimestamp;

    // 1. Data Normalization (Auto-Repair): Ensure numeric timestamps
    if (!activationTS && persistentStats.activationDate) {
      const currentYear = new Date().getFullYear();
      const d = new Date(`${persistentStats.activationDate} ${currentYear}`);
      if (d.getTime() > now) d.setFullYear(currentYear - 1);
      activationTS = d.getTime();
      persistentStats.activationTimestamp = activationTS;
      logger.info(`[RadarService] 🛠️ MIGRATION: Auto-repaired activationTS for ${username} from legacy date: ${persistentStats.activationDate}`);
      isDirty = true;
    }

    const elapsedMS = now - (activationTS || now);

    // --- 🛠️ DATA MIGRATION (V2.2 - Legacy Cleanup) ---
    // Safely migrate old array-based siteActivity to the new incremental counter.
    if (persistentStats.siteActivity && Array.isArray(persistentStats.siteActivity)) {
      persistentStats.siteActivityCount = persistentStats.siteActivity.length;
      delete persistentStats.siteActivity; // This removes the field from the object
      isDirty = true;
      logger.info(`[RadarService] 🧹 MIGRATION: Converted legacy siteActivity array to counter for ${username}`);
    }

    // --- 🎯 INCREMENTAL ACTIVITY SYSTEM (Budget Friendly) ---
    // Instead of querying 30 days of history, we increment a counter daily during the Cron.
    // 1. Check if user was active in today's telemetry set
    const todayStr = new Date().toISOString().split('T')[0];
    const isActiveToday = await statsService.checkPlayerActivity(username, todayStr);

    if (isActiveToday && source === 'cron') {
      persistentStats.siteActivityCount = (persistentStats.siteActivityCount || 0) + 1;
      isDirty = true;
      logger.debug(`[RadarService] 📈 Activity recorded for ${username}. Total: ${persistentStats.siteActivityCount}`);
    }

    // 2. Evaluation & Renewal (Cron Only)
    if (source === 'cron' && elapsedMS >= gracePeriodMS) {
      const siteActivityDays = persistentStats.siteActivityCount || 0;

      if (siteActivityDays >= 15) {
        logger.info(`[RadarService] 🏆 RENEWAL: ${username} passed evaluation (${siteActivityDays}/15 days). New window starts.`);
        persistentStats.activationTimestamp = now; 
        persistentStats.siteActivityCount = 0; // RESET for next month
        isDirty = true;
      } else {
        logger.info(`[RadarService] 🧹 PRUNING: ${username} failed evaluation (${siteActivityDays}/15 site days). Removing from Radar.`);
        await statsService.untrackPlayer(username);
        isTracked = false; 
      }
    }

    return { isDirty, isTracked };
  }
};

module.exports = RadarService;
