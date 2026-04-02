const express = require('express');
const router = express.Router();

const playerController = require('../controllers/playerController');

/**
 * Main endpoint for player ELO and next rank info.
 */
router.get('/elo/:username', (req, res) => playerController.getPlayerElo(req, res));

/**
 * Endpoint for top 100 leaderboard suggestions.
 */
router.get('/top-players', (req, res) => playerController.getTopPlayers(req, res));

module.exports = router;
