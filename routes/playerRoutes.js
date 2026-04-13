const express = require('express');
const router = express.Router();

const playerController = require('../controllers/playerController');
const { requireAuth, optionalAuth } = require('../middlewares/auth');
const logger = require('../utils/logger');

/**
 * Overlay endpoint: serves interval-aware ELO data with two-valve concurrency control.
 */
router.get('/overlay/:id', requireAuth, (req, res) => playerController.getOverlayStats(req, res));

/**
 * Search endpoint: returns full ELO data for authenticated web lookups.
 */
router.get('/search/:username', requireAuth, (req, res) => playerController.getSearchStats(req, res));

/**
 * Endpoint for top 100 leaderboard suggestions.
 */
router.get('/top-players', requireAuth, (req, res) => playerController.getTopPlayers(req, res));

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
