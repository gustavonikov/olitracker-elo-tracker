const express = require('express');
const playerStatsService = require('../services/playerStatsService');
const router = express.Router();

const playerController = require('../controllers/playerController');
const playerService = require('../services/playerService');
const { isPlayerTracked, recordTrackedPlayer } = require('../services/statsService');
const logger = require('../utils/logger');

const { requireAuth, optionalAuth } = require('../middlewares/auth');

/**
 * Overlay endpoint: serves interval-aware ELO data with two-valve concurrency control.
 * Requires JWT auth (owner or admin).
 */
router.get('/overlay/:username', requireAuth, (req, res) => playerController.getOverlayStats(req, res));

/**
 * Search endpoint: returns full ELO data for authenticated web lookups.
 * Requires JWT auth (any logged-in user).
 */
router.get('/search/:username', requireAuth, (req, res) => playerController.getSearchStats(req, res));

/**
 * Endpoint for top 100 leaderboard suggestions.
 */
router.get('/top-players', requireAuth, (req, res) => playerController.getTopPlayers(req, res));

/**
 * VIP TRACKING: Check if a player's radar is active.
 * GET /api/tracking/status?name=emip
 */
router.get('/tracking/status', requireAuth, async (req, res) => {
  const { name } = req.query;
  if (!name) return res.status(400).json({ error: 'Name is required' });
  try {
    const tracked = await isPlayerTracked(name);
    res.json({ name: name.toLowerCase(), tracked });
  } catch (err) {
    logger.error(`[Tracking] Status check failed for ${name}: ${err.message}`);
    res.status(500).json({ error: err.message });
  }
});

/**
 * VIP TRACKING: Activate radar for a player (permanent until 30-day inactivity).
 * POST /api/tracking/activate  { name: "emip" }
 */
router.post('/tracking/activate', requireAuth, async (req, res) => {
  const { name } = req.body;
  if (!name) return res.status(400).json({ error: 'Name is required' });

  try {
    // 🛡️ SECURITY GUARD: If player is already tracked, DO NOT overwrite the timestamp!
    // This prevents "ghost" activations or redundant clicks from resetting the 30-day window.
    const alreadyTracked = await isPlayerTracked(name);
    if (alreadyTracked) {
      return res.json({ success: true, name: name.toLowerCase(), tracked: true, status: 'already_active' });
    }

    await recordTrackedPlayer(name);
    
    // Initialize the 30-day discrete window in persistent stats
    const stats = await playerStatsService.getPlayerStats(name);
    
    // Only set these if they don't exist yet to protect the original start date
    if (!stats.activationTimestamp) {
      stats.activationTimestamp = Date.now();
      stats.activationDate = new Date().toLocaleDateString('en-US', { month: 'long', day: '2-digit' });
      stats.activationSource = 'radar';
      await playerStatsService.saveStats(name, stats);
    } else if (!stats.activationSource) {
      // Backfill with radar if already tracked but source is unknown
      stats.activationSource = 'radar';
      await playerStatsService.saveStats(name, stats);
    }

    // CRITICAL: Clear the RAM cache immediately after activation.
    await playerService.clearPlayerCache(name);

    res.json({ success: true, name: name.toLowerCase(), tracked: true });
  } catch (err) {
    logger.error(`[Tracking] Activation failed for ${name}: ${err.message}`);
    res.status(500).json({ error: err.message });
  }
});

// Radar Tracking: Record a site visit for a tracked player
router.post('/tracking/visit', requireAuth, async (req, res) => {
  const { name } = req.body;
  if (!name) return res.status(400).json({ error: 'Username is required' });
  
  try {
    const recorded = await playerStatsService.recordSiteVisit(name);
    res.json({ success: true, newVisit: recorded });
  } catch (err) {
    logger.error(`[Tracking] Site visit recording failed for ${name}: ${err.message}`);
    res.status(500).json({ error: err.message });
  }
});

/**
 * TELEMETRY: Capture browser-side logs and sync them to the server console.
 * POST /api/telemetry/log (Supports legacy overlays via optional auth)
 */
router.post('/telemetry/log', optionalAuth, (req, res) => {
  const { level, message, context, platform, username } = req.body;
  const userLabel = username ? ` [${username}]` : '';
  const platformLabel = platform ? ` [${platform}]` : '';
  const logMessage = `[BROWSER-${level || 'INFO'}]${platformLabel}${userLabel} ${message}`;

  // Ensure context is readable if it's an object (like ttwebview props)
  let logContext = context;
  if (context && typeof context === 'object' && Object.keys(context).length > 0) {
    try {
      logContext = JSON.stringify(context);
    } catch {
      logContext = '[Complex Object]';
    }
  }

  if (level === 'ERROR') {
    logger.error(logMessage, logContext || '');
  } else if (level === 'WARN') {
    logger.warn(logMessage, logContext || '');
  } else {
    logger.info(logMessage, logContext || '');
  }

  res.json({ success: true });
});

module.exports = router;
