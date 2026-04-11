const playerService = require('../services/playerService');
const adminService = require('../services/adminService');
const leaderboardService = require('../services/leaderboardService');
const CONFIG = require('../config/config');
const Utils = require('../utils/utils');
const statsService = require('../services/statsService');
const logger = require('../utils/logger');

// Local sticky cache for intervals (Memory only to save Redis tax)
// Format: { username: { platform: string, interval: number, expires: number } }
const stickyCache = {};

/**
 * Controller for Player-related ELO and ranking operations.
 */
class PlayerController {

  /**
   * Main API handler for fetching ELO data.
   * Handles caching, security signatures, and dynamic hibernation.
   * 
   * @param {import('express').Request} req - Express request object.
   * @param {import('express').Response} res - Express response object.
   * @returns {Promise<void>}
   * @async
   */
  async getPlayerElo(req, res) {
    const username = req.params.username;
    const source = req.query.source || 'web';
    const platform = (req.query.platform || 'TWITCH').trim().toUpperCase();

    if (!username?.trim()) {
      return res.status(400).json({ error: 'Username is required' });
    }

    const location = Utils.formatLocation(req.headers);
    const trigger = req.query.trigger || 'unknown';
    const displaySource = source === 'overlay' ? (platform || 'OVERLAY') : source.toUpperCase();
    logger.info(`[🔍 ${displaySource}] Player: ${username} | Trigger: ${trigger.toUpperCase()} | ${location}`);

    try {
      // 1. Fetch current settings (Dynamic Valve)
      const overlayConfig = await adminService.getOverlayConfig();

      // 2. VALVE / HIBERNATION CONTROL (GLOBAL KILL-SWITCH)
      const isManualHibernation = overlayConfig.min === 0;
      const validKey = Utils.generateOverlaySignature(username);

      if (source === 'overlay') {
        // D. Global Valve Control (Hibernation Mode)
        // If the valve is set to 0, allowed players will still work but in a slow hibernation loop.
        if (isManualHibernation) {
          logger.info(`[Hibernation] 💤 Global Lockdown active. Hibernating ${username}`);
          return res.json({
            error: 'Hibernation active.',
            hibernation: true,
            status: 'hibernating',
            overlayConfig: {
              ...overlayConfig,
              min: CONFIG.OVERLAY.HIBERNATION_INTERVAL,
              max: CONFIG.OVERLAY.HIBERNATION_INTERVAL,
              forceNextPoll: CONFIG.OVERLAY.HIBERNATION_INTERVAL
            }
          });
        }
      }

      // 4. FETCH OR SCRAPE DATA
      const previousElo = req.query.previousElo ? parseInt(req.query.previousElo, 10) : null;
      const hintTracked = req.query.tracked; // Can be 'true', 'false', or undefined
      const result = await playerService.getPlayerData(username, source, previousElo, hintTracked);

      // 5. SCRAPER SUCCESS: Prepare Response
      const isWhitelisted = (overlayConfig.allowedPlayers || []).map(p => p.trim().toLowerCase()).includes(username.toLowerCase());
      const isAdmin = req.user && req.user.role === 'admin';
      const isOwner = req.user && req.user.playerName && req.user.playerName.toLowerCase() === username.toLowerCase();

      // A. Specialized logic for Overlay Source
      if (source === 'overlay') {
        const dynamicConfig = await this._applyOverlayConcurrencyAndSync(username, platform, result, overlayConfig);
        const sanitized = this._sanitizeOverlayConfig(dynamicConfig);
        
        // [V5.4] Strict Multi-Tenant Security: Signature ONLY for Admin or Owner
        if (isWhitelisted && (isAdmin || isOwner)) {
          sanitized.signature = validKey;
        } else if (!isAdmin && !isOwner) {
          logger.warn(`[Security] Unauthorized signature request for ${username} by ${req.user?.username || 'unknown'}`);
        }
        
        return res.json({ ...result, isWhitelisted, overlayConfig: sanitized });
      }

      // B. Standard logic for Web/Lookup
      res.setHeader('X-Cache', result._cached ? 'HIT' : 'MISS');
      delete result._cached;
      
      return res.json({ 
        ...result, 
        isWhitelisted, 
        isOwner, // Inform UI if context is personal
        overlayConfig 
      });

    } catch (err) {
      // 1. Emergency Lockdown (Circuit Breaker) Handling
      if (err.isLockdown) {
        return res.status(503).json({
          error: 'Scraping Paused: Anti-Bot Protection Active.',
          hibernation: true,
          cooldown: err.retryAfter || 1800000,
          message: 'The system detected a high block rate. Pausing to safeguard the server IP.'
        });
      }

      // 2. Not Found - Specific Player Doesn't Exist
      if (err.status === 404 || err.response?.status === 404) {
        return res.status(404).json({ error: `Hmm, we couldn't find "${username}". Make sure the name is correct.` });
      }

      // 3. Source Blocked (Cloudflare) Handling
      if (err.status === 403) {
        return res.status(403).json({
          success: false,
          status: 'blocked',
          error: 'Connection limited by Oli Tracker.',
          message: 'The source website (Oli Tracker) is currently restricting automated access. Please try again after a short wait.'
        });
      }

      // 4. Generic Failures
      logger.error(`[API] Scrape failed for ${username}: ${err.message}`);
      return res.status(500).json({ error: 'Internal server error or Oli Tracker unavailable.' });
    }
  }

  /**
   * Fetch top players leaderboard suggestions.
   * Light wrapper for the leaderboardService.
   * 
   * @param {import('express').Request} req - Express request object.
   * @param {import('express').Response} res - Express response object.
   * @returns {Promise<void>}
   * @async
   */
  async getTopPlayers(req, res) {
    logger.info('[API] /top-players hit');
    try {
      // Cache at the Edge (CDN) for 30 minutes
      res.setHeader('Cache-Control', 'public, s-maxage=1800, stale-while-revalidate=300');
      const players = await leaderboardService.getLeaderboardSuggestions();
      res.json(players);
    } catch (err) {
      logger.error(`[API] /top-players error: ${err.message}`);
      res.status(500).json([]);
    }
  }

  /**
   * Filters the overlay configuration to expose only non-sensitive fields
   * required by the overlay client. Prevents leakage of admin lists and secrets.
   * 
   * @param {Object} config - The raw overlay configuration.
   * @returns {Object} - Sanitized configuration.
   * @private
   */
  _sanitizeOverlayConfig(config) {
    return {
      min: config.min,
      max: config.max,
      forceNextPoll: config.forceNextPoll,
      cooldown: config.cooldown
    };
  }

  /**
   * Applies concurrency throttling and updates the overlay connection interval.
   * 
   * @param {string} username - Player username.
   * @param {string} platform - Platform (e.g., TWITCH, YOUTUBE).
   * @param {Object} result - Scraped/Cached player data.
   * @param {Object} overlayConfig - Current overlay configuration.
   * @returns {Promise<Object>} - Updated overlay configuration.
   * @async
   * @private
   */
  async _applyOverlayConcurrencyAndSync(username, platform, result, overlayConfig) {
    const dynamicConfig = { ...overlayConfig };

    // Register activity with platform
    await statsService.recordOverlayActivity(username, platform);

    // Adaptive Poll Interval (Congestion Control)
    const activePlayers = await statsService.getActiveUniquePlayersCount(CONFIG.OVERLAY.CONCURRENCY_WINDOW);
    let multiplier = 1.0;
    let throttleMsg = ' | ✅ 1.0x (No Throttle)';

    if (activePlayers > 1) {
      const step = dynamicConfig.concurrencyStep ?? CONFIG.OVERLAY.CONCURRENCY_STEP;
      multiplier = 1 + (activePlayers - 1) * step;
      throttleMsg = ` | 🚦 Throttling: ${multiplier.toFixed(2)}x (${activePlayers} Users)`;
    }

    dynamicConfig.min = Math.max(8000, Math.round(dynamicConfig.min * multiplier));
    dynamicConfig.max = Math.max(10000, Math.round(dynamicConfig.max * multiplier));

    let statusMsg = '';
    if (result.eloChanged) {
      const finalCooldown = Math.max(CONFIG.OVERLAY.POST_CHANGE_COOLDOWN, dynamicConfig.min);
      statusMsg = ' | 🏁 MATCH FINISH! (5m Cooldown)';
      dynamicConfig.forceNextPoll = finalCooldown;
      dynamicConfig.min = finalCooldown;
      dynamicConfig.max = finalCooldown;
    } else if (result.idleTime > CONFIG.OVERLAY.STAGNATION_LIMIT) {
      statusMsg = ` | 💤 Stagnation (${Math.round(result.idleTime / 60000)}m)`;
      dynamicConfig.forceNextPoll = CONFIG.OVERLAY.HIBERNATION_INTERVAL;
      dynamicConfig.min = CONFIG.OVERLAY.HIBERNATION_INTERVAL;
      dynamicConfig.max = CONFIG.OVERLAY.HIBERNATION_INTERVAL;
    }

    const syncMsg = this._predictiveSyncAlignment(username, platform, dynamicConfig, statusMsg !== '');

    logger.info(`[🔍 ${platform.toUpperCase()}] ${username}${statusMsg}${syncMsg}${throttleMsg} | Next: ${Math.round(dynamicConfig.forceNextPoll / 1000)}s`);
    return dynamicConfig;
  }

  /**
   * Calculates the interval for multi-platform sync and handles sticky caching.
   * 
   * @param {string} username - Player username.
   * @param {string} platform - Current platform.
   * @param {Object} dynamicConfig - Configuration object to be updated.
   * @param {boolean} isSpecialStatus - Flag if there is a special status (match finish/stagnation).
   * @returns {string} - Log message for synchronization status.
   * @private
   */
  _predictiveSyncAlignment(username, platform, dynamicConfig, isSpecialStatus) {
    const now = Date.now();
    const cacheKey = username.toLowerCase();
    const existing = stickyCache[cacheKey];
    const DESIRED_GAP_MS = 8000;

    let nextPollMs = 0;
    let syncMsg = '';

    // Fast exit if special status or no partner to sync with
    if (isSpecialStatus || !existing || existing.platform === platform) {
      nextPollMs = (dynamicConfig.min === dynamicConfig.max)
        ? dynamicConfig.min
        : Math.floor(Math.random() * (dynamicConfig.max - dynamicConfig.min + 1)) + dynamicConfig.min;

      syncMsg = isSpecialStatus ? ' | 🔗 Sync: Paused (Cooldown)' : (existing ? ' | 🔗 Sync: Stable' : ' | 📥 Sync: First Poll');

      dynamicConfig.forceNextPoll = nextPollMs;
      dynamicConfig.min = nextPollMs;
      dynamicConfig.max = nextPollMs;
      stickyCache[cacheKey] = { platform, interval: nextPollMs, timestamp: now };
      return syncMsg;
    }

    const nextExpectedOther = existing.timestamp + existing.interval;
    const currentGap = nextExpectedOther - now;
    const partnerInterval = existing.interval || dynamicConfig.max;

    const isInLeadWindow = (currentGap >= 2000 && currentGap <= 15000);
    const isInFollowWindow = (currentGap >= (partnerInterval - 15000) && currentGap <= (partnerInterval - 2000));
    const isActuallyAligned = isInLeadWindow || isInFollowWindow;

    if (!isActuallyAligned) {
      nextPollMs = (nextExpectedOther + DESIRED_GAP_MS) - now;
      if (nextPollMs < 10000 || nextPollMs > (dynamicConfig.max * 1.5)) {
        nextPollMs = Math.floor(Math.random() * (dynamicConfig.max - dynamicConfig.min + 1)) + dynamicConfig.min;
      }
      syncMsg = ` | 🔄 Sync: Re-aligning with ${existing.platform.toUpperCase()}`;
    } else {
      if (isInFollowWindow && existing.interval) {
        nextPollMs = existing.interval;
        syncMsg = ` | 🔗 Sync: Aligned (Shadowing ${existing.interval / 1000}s)`;
      } else {
        nextPollMs = Math.floor(Math.random() * (dynamicConfig.max - dynamicConfig.min + 1)) + dynamicConfig.min;
        syncMsg = ` | 🔗 Sync: Aligned (Leading ${nextPollMs / 1000}s)`;
      }
    }

    dynamicConfig.forceNextPoll = nextPollMs;
    dynamicConfig.min = nextPollMs;
    dynamicConfig.max = nextPollMs;
    stickyCache[cacheKey] = { platform, interval: nextPollMs, timestamp: now };

    return syncMsg;
  }
}

module.exports = new PlayerController();
