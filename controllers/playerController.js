const playerService = require('../services/playerService');
const adminService = require('../services/adminService');
const leaderboardService = require('../services/leaderboardService');
const CONFIG = require('../config/config');
const { normalizeMode } = require('../config/rankedModes');
const Utils = require('../utils/utils');
const { isOwner: checkIsOwner } = require('../utils/authUtils');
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
   * Overlay-specific handler for GET /api/overlay/:username.
   * Requires JWT auth (owner or admin). Handles hibernation, two-valve selection,
   * concurrency throttling, and platform sync.
   *
   * @param {import('express').Request} req - Express request object.
   * @param {import('express').Response} res - Express response object.
   * @returns {Promise<void>}
   * @async
   */
  async getOverlayStats(req, res) {
    const identifier = req.params.id;
    const platform = (req.query.platform || 'TWITCH').trim().toUpperCase();

    if (!identifier?.trim()) {
      return res.status(400).json({ error: 'Username or Epic ID is required' });
    }

    // [V6.0] UUID Guard: Only accept 32-char hex epicIds for Zero-Redis-Tax polling.
    // Legacy name-based links are rejected to protect the Redis quota.
    if (!Utils.isEpicId(identifier.trim())) {
      logger.warn(`[Overlay] ⛔ Rejected legacy name-based link for '${identifier}'. Returning 400.`);
      return res.status(400).json({
        error: 'Overlay link outdated.',
        message: 'Please log in to the dashboard and copy your updated overlay link (uses Epic ID for better performance).',
        action: 'update_link'
      });
    }

    // [V6.2] Ownership Guard: Admins can poll any epicId; regular users are restricted to their own.
    // epicId is in the JWT since V6.2. JWT rotation on deploy forces re-login — no migration fallback needed.
    if (req.user?.role !== 'admin') {
      const userEpicId = req.user?.epicId || null;

      // Case A: No epicId in JWT — two sub-cases with different UX implications:
      if (!userEpicId) {
        // A1: epicId key is ABSENT (pre-V6.2 token) — re-login will pull epicId from DB if it exists.
        if (!('epicId' in req.user)) {
          logger.warn(`[Overlay] ⚠️ Outdated session: '${req.user?.username}' has no epicId in JWT.`);
          return res.status(403).json({
            error: 'Session outdated.',
            message: 'Please log in again to refresh your session and copy your new overlay link.',
            action: 'relogin'
          });
        }

        // A2: epicId key is PRESENT but null — fresh login, but account has no epicId registered.
        //     Re-login will NOT help. Admin must seed the epicId via the dashboard.
        logger.warn(`[Overlay] ⚠️ No epicId registered: '${req.user?.username}' account is not configured for overlay.`);
        return res.status(403).json({
          error: 'Overlay not configured.',
          message: 'Your account does not have an overlay set up. Please contact the admin to register your Epic ID.',
          action: 'contact_admin'
        });
      }

      // Case B: Valid epicId in JWT but does not match the requested overlay — unauthorized access attempt.
      if (userEpicId.toLowerCase() !== identifier.trim().toLowerCase()) {
        logger.warn(`[Overlay] 🛡️ Access denied: '${req.user?.username}' tried to poll epicId '${identifier}'.`);
        return res.status(403).json({
          error: 'Access denied.',
          message: 'You are not authorized to access this overlay.'
        });
      }
    }

    // epicId is used as the lookup key — required to trigger the UUID Fast-Path in dataResolver
    const username = identifier.trim().toLowerCase();
    // playerName from JWT is the human-readable display name (used for logs only — lookup still needs epicId)
    const displayLabel = req.user?.playerName || username;

    const location = Utils.formatLocation(req.headers);
    const jwtLabel = displayLabel !== username ? ` (${displayLabel})` : '';
    // [Q1] Technical log (debug): identify the context but don't hijack the summary.
    logger.debug(`[Overlay] Ident: ${username}${jwtLabel} | Trigger: ${(req.query.trigger || 'unknown').toUpperCase()} | ${location}`);

    try {
      // 1. Fetch two-valve configuration
      const overlayConfig = await adminService.getOverlayConfig();

      // [V6.3] Overlay Permission Guard: zero-Redis cost — allowedPlayers is bundled in overlayConfig.
      // Complements the ownership guard: ownership = "is it your epicId?", permission = "are you whitelisted?".
      if (req.user?.role !== 'admin') {
        const playerName = req.user?.playerName?.trim().toLowerCase();
        const isPermitted = (overlayConfig.allowedPlayers || [])
          .map(p => p.toLowerCase())
          .includes(playerName);

        if (!isPermitted) {
          logger.warn(`[Overlay] 🚫 Not permitted: '${req.user?.username}' (playerName: '${playerName}') is not in allowedPlayers.`);
          return res.status(403).json({
            error: 'Overlay not permitted.',
            message: 'You are not authorized to use the overlay. Please contact the admin.',
            action: 'contact_admin'
          });
        }
      }

      // [V6.4] Per-Player Force Hibernation: admin can park a specific player in indefinite
      // hibernation without affecting others. Uses the same overlayConfig already loaded above
      // (zero Redis cost). Admins are exempt — same pattern as the allowedPlayers guard.
      if (req.user?.role !== 'admin') {
        const playerName = req.user?.playerName?.trim().toLowerCase();
        const isForceHibernated = (overlayConfig.hibernatedPlayers || [])
          .includes(playerName);

        if (isForceHibernated) {
          logger.info(`[Hibernation] 💤 Force-Hibernated: ${displayLabel}`);
          return res.json({
            hibernation: true,
            status: 'hibernating',
            overlayConfig: {
              min: CONFIG.OVERLAY.HIBERNATION_INTERVAL,
              max: CONFIG.OVERLAY.HIBERNATION_INTERVAL,
              forceNextPoll: CONFIG.OVERLAY.HIBERNATION_INTERVAL
            }
          });
        }
      }

      // 2. GLOBAL KILL-SWITCH: api.min=0 activates hibernation mode for ALL players.
      //    Allowed players continue pinging but at the slow hibernation interval.
      if (overlayConfig.api.min === 0) {
        logger.info(`[Hibernation] 💤 Global Lockdown active. Hibernating ${username}`);
        return res.json({
          error: 'Hibernation active.',
          hibernation: true,
          status: 'hibernating',
          overlayConfig: {
            min: CONFIG.OVERLAY.HIBERNATION_INTERVAL,
            max: CONFIG.OVERLAY.HIBERNATION_INTERVAL,
            forceNextPoll: CONFIG.OVERLAY.HIBERNATION_INTERVAL
          }
        });
      }

      // 3. Fetch player data (Oli API)
      const previousElo = req.query.previousElo ? parseInt(req.query.previousElo, 10) : null;
      const isSimplified = req.query.simplified === '1';
      const sessionStartElo = req.query.sessionStartElo ? parseInt(req.query.sessionStartElo, 10) : null;
      // Ranked mode ('br' | 'reload'). Unknown/absent values degrade silently to 'br' so legacy OBS URLs keep working.
      const mode = normalizeMode(req.query.mode);
      const result = await playerService.getPlayerData(username, 'overlay', previousElo, isSimplified, sessionStartElo, mode);

      // 4. Valve selection: API valve controls the polling interval.
      const valveConfig = overlayConfig.api;

      // Enrich displayLabel with result.username (cached_username from Oli API) —
      // this is the authoritative Fortnite name, available even if playerName is absent from JWT.
      const finalName = result.username || displayLabel;
      const isWhitelisted = (overlayConfig.allowedPlayers || [])
        .map(p => p.trim().toLowerCase())
        .includes(finalName.toLowerCase());

      const dynamicConfig = await this._applyOverlayConcurrencyAndSync(finalName, platform, result, valveConfig);
      const sanitized = this._sanitizeOverlayConfig(dynamicConfig);

      return res.json({ ...result, isWhitelisted, overlayConfig: sanitized });

    } catch (err) {
      return this._handleFetchError(err, username, res);
    }
  }

  /**
   * Web search handler for GET /api/search/:username.
   * Requires JWT auth (any authenticated user). Returns standard ELO data
   * without overlay-specific fields (intervals, sync, concurrency).
   *
   * @param {import('express').Request} req - Express request object.
   * @param {import('express').Response} res - Express response object.
   * @returns {Promise<void>}
   * @async
   */
  async getSearchStats(req, res) {
    const username = req.params.username;

    if (!username?.trim()) {
      return res.status(400).json({ error: 'Username is required' });
    }

    const location = Utils.formatLocation(req.headers);
    // [Q1] Log buffering for web search
    const reqLogs = [`[Search] User: ${username} | ${location}`];

    try {
      const previousElo = req.query.previousElo ? parseInt(req.query.previousElo, 10) : null;

      // Respect ?source=cron from trusted callers (internal_service / admin) only.
      // Regular web users always get 'lookup' regardless of query param to prevent sync abuse.
      const isTrustedCaller = req.user?.role === 'admin';
      const requestedSource = isTrustedCaller ? (req.query.source || 'lookup') : 'lookup';

      const result = await playerService.getPlayerData(username, requestedSource, previousElo);

      const overlayConfig = await adminService.getOverlayConfig();
      const isWhitelisted = (overlayConfig.allowedPlayers || [])
        .map(p => p.trim().toLowerCase())
        .includes(username.toLowerCase());
      const isOwner = checkIsOwner(req.user, username);

      res.setHeader('X-Cache', result._cached ? 'HIT' : 'MISS');
      delete result._cached;

      const epicId = result._epicId || null;
      delete result._epicId;

      // [Q1] Flush logs: Status first, then details
      logger.info(`[🔍 WEB] ${username} | 🏁 Finish | ${location}`);
      reqLogs.forEach(msg => logger.debug(msg));

      return res.json({ ...result, isWhitelisted, isOwner, epicId });

    } catch (err) {
      return this._handleFetchError(err, username, res);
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
   * Shared error handler for both getOverlayStats and getSearchStats.
   * Normalizes Lockdown, 404, 403, and generic errors into clean HTTP responses.
   *
   * @param {Error} err - The caught error.
   * @param {string} username - Player username (for user-facing messages).
   * @param {import('express').Response} res - Express response object.
   * @returns {import('express').Response}
   * @private
   */
  _handleFetchError(err, username, res) {
    if (err.isLockdown) {
      return res.status(503).json({
        error: 'Scraping Paused: Anti-Bot Protection Active.',
        hibernation: true,
        cooldown: err.retryAfter || CONFIG.SECURITY.LOCKDOWN_DURATION_MS,
        message: 'The system detected a high block rate. Pausing to safeguard the server IP.'
      });
    }

    // Raw Oli API failure details (status, step, body) — exposed for debugging.
    const upstream = err.upstreamStatus !== undefined
      ? { status: err.upstreamStatus, step: err.upstreamStep, body: this._parseUpstreamBody(err.upstreamBody) }
      : undefined;

    if (err.status === 404 || err.response?.status === 404) {
      return res.status(404).json({ error: `Hmm, we couldn't find "${username}". Make sure the name is correct.`, upstream });
    }

    if (err.status === 403) {
      return res.status(403).json({
        success: false,
        status: 'blocked',
        error: 'Connection limited by Oli Tracker.',
        message: 'The source website (Oli Tracker) is currently restricting automated access. Please try again after a short wait.',
        upstream
      });
    }

    const status = err.status || 500;
    const message = (status === 500) ? 'Internal server error or Oli Tracker unavailable.' : err.message;

    logger.error(`[API] Fetch failed for ${username}: ${err.message}${upstream ? ` | upstream: ${JSON.stringify(upstream)}` : ''}`);
    return res.status(status).json({ error: message, upstream });
  }

  /**
   * Parses a raw upstream response body into JSON when possible.
   *
   * @param {string|null|undefined} body - Raw body text captured from the Oli API.
   * @returns {Object|string|null} Parsed JSON, the raw string, or null when absent.
   * @private
   */
  _parseUpstreamBody(body) {
    if (!body) return null;
    try {
      return JSON.parse(body);
    } catch {
      return body;
    }
  }

  /**
   * Filters the overlay configuration to expose only non-sensitive fields
   * required by the overlay client. Prevents leakage of admin lists and secrets.
   *
   * @param {Object} config - The dynamic valve configuration (post-throttling).
   * @returns {Object} Sanitized configuration safe for client consumption.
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
   * Applies concurrency throttling and updates the overlay poll interval.
   * Works with a pre-selected valve config (api or scraper), NOT the full overlayConfig.
   *
   * Floor values (8000ms/10000ms) are hard-coded safety nets against misconfiguration.
   * Values below these are silently clamped. The exception is min=0, which is the
   * global hibernation kill-switch and is handled upstream in getOverlayStats.
   *
   * @param {string} username - Player username.
   * @param {string} platform - Platform (e.g., TWITCH, YOUTUBE).
   * @param {Object} result - Player data.
   * @param {{ min: number, max: number, step: number }} valveConfig - Selected valve.
   * @param {string[]} reqLogs - Array to collect technical logs before final flush.
   * @returns {Promise<Object>} Updated valve configuration with forceNextPoll set.
   * @async
   * @private
   */
  async _applyOverlayConcurrencyAndSync(username, platform, result, valveConfig) {
    const dynamicConfig = { ...valveConfig };

    // Register activity for concurrency tracking
    await statsService.recordOverlayActivity(username, platform);

    // Adaptive Poll Interval (Congestion Control)
    const activePlayers = await statsService.getActiveUniquePlayersCount(CONFIG.OVERLAY.CONCURRENCY_WINDOW);
    let multiplier = 1.0;
    let throttleMsg = ' | ✅ 1.0x (No Throttle)';

    if (activePlayers > 1) {
      const step = valveConfig.step ?? CONFIG.OVERLAY.CONCURRENCY_STEP;
      multiplier = 1 + (activePlayers - 1) * step;
      throttleMsg = ` | 🚦 Throttling: ${multiplier.toFixed(2)}x (${activePlayers} Users)`;
    }

    // Floor: 8s/10s safety net — silently clamp values below threshold.
    // Note: min=0 is the kill-switch (hibernation), handled before reaching this point.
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

    // [Q1] Sync Summary (Info): This will be the primary summary in Vercel as technical logs are Debug level.
    const summary = `[🔍 ${platform.toUpperCase()}] ${username}${statusMsg}${syncMsg}${throttleMsg} | Next: ${Math.round(dynamicConfig.forceNextPoll / 1000)}s`;
    logger.info(summary);

    return dynamicConfig;
  }

  /**
   * Calculates the interval for multi-platform sync and handles sticky caching.
   *
   * @param {string} username - Player username.
   * @param {string} platform - Current platform.
   * @param {Object} dynamicConfig - Configuration object to be updated.
   * @param {boolean} isSpecialStatus - Flag if there is a special status (match finish/stagnation).
   * @returns {string} Log message for synchronization status.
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
