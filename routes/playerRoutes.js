const express = require('express');
const playerStatsService = require('../services/playerStatsService');
const router = express.Router();

const playerController = require('../controllers/playerController');
const playerService = require('../services/playerService');
const { isPlayerTracked, recordTrackedPlayer } = require('../services/statsService');

/**
 * Main endpoint for player ELO and next rank info.
 */
router.get('/elo/:username', (req, res) => playerController.getPlayerElo(req, res));

/**
 * Endpoint for top 100 leaderboard suggestions.
 */
router.get('/top-players', (req, res) => playerController.getTopPlayers(req, res));

/**
 * VIP TRACKING: Check if a player's radar is active.
 * GET /api/tracking/status?name=emip
 */
router.get('/tracking/status', async (req, res) => {
  const { name } = req.query;
  if (!name) return res.status(400).json({ error: 'Name is required' });
  try {
    const tracked = await isPlayerTracked(name);
    res.json({ name: name.toLowerCase(), tracked });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * VIP TRACKING: Activate radar for a player (permanent until 30-day inactivity).
 * POST /api/tracking/activate  { name: "emip" }
 */
router.post('/tracking/activate', async (req, res) => {
  const { name } = req.body;
  if (!name) return res.status(400).json({ error: 'Name is required' });
  try {
    await recordTrackedPlayer(name);
    
    // Initialize/Reset the 30-day discrete window in persistent stats
    const playerStatsService = require('../services/playerStatsService');
    const stats = await playerStatsService.getPlayerStats(name);
    stats.activationTimestamp = Date.now();
    stats.activationDate = new Date().toLocaleDateString('en-US', { month: 'long', day: '2-digit' });
    await playerStatsService.saveStats(name, stats);

    // CRITICAL: Clear the RAM cache immediately after activation.
    await playerService.clearPlayerCache(name);

    res.json({ success: true, name: name.toLowerCase(), tracked: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Radar Tracking: Record a site visit for a tracked player
router.post('/tracking/visit', async (req, res) => {
  const { name } = req.body;
  if (!name) return res.status(400).json({ error: 'Username is required' });
  
  try {
    const recorded = await playerStatsService.recordSiteVisit(name);
    res.json({ success: true, newVisit: recorded });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
