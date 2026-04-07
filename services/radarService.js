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
   * @returns {Promise<{isDirty: boolean, isTracked: boolean}>}
   */
  async handleSync(username, persistentStats, source) {
    const now = Date.now();
    let isTracked = await statsService.isPlayerTracked(username);
    let isDirty = false;

    if (!isTracked) return { isDirty, isTracked: false };

    // --- 🎯 DISCRETE CHECKPOINT SYSTEM (V2.1 - Site Activity Based) ---
    // Rule: 30-day discrete evaluation window. Evaluate only on day 30+.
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

    // 2. Evaluation & Renewal (Cron Only)
    // We only perform the heavy evaluation during Cron runs to ensure a stable 30-day checkpoint.
    if (source === 'cron' && elapsedMS >= gracePeriodMS) {
      // Rule: 15 days of SITE ACTIVITY (Dashboard visits) required to stay on Radar.
      const siteActivityDays = (persistentStats.siteActivity || []).length;

      if (siteActivityDays >= 15) {
        logger.info(`[RadarService] 🏆 RENEWAL: ${username} passed evaluation (${siteActivityDays}/15 site days). New window starts.`);
        persistentStats.activationTimestamp = now; // RESET window for next 30 days
        persistentStats.siteActivity = [];        // RESET activity counter for the new window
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
