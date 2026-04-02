require('dotenv').config();
const express = require('express');
const path = require('path');
const leaderboardService = require('./services/leaderboardService');
const playerController = require('./controllers/playerController');
const adminService = require('./services/adminService');
const statsService = require('./services/statsService');
const securityService = require('./services/securityService');

const MASTER_KEY = process.env.ADMIN_SECRET;

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
app.use(express.static(path.join(__dirname, 'public')));

// -- (Moved to Services) --
// Centralized cache management now resides in services/playerService.js

// -- ROUTES --

/**
 * CRON ENDPOINT: Triggered by Vercel Cron
 * Updates the global top 100 leaderboard cache in Vercel KV.
 */
app.get('/api/admin/refresh-leaderboard', async (req, res) => {
  // Security check: Use the centralized MASTER_KEY if defined
  if (MASTER_KEY) {
    const authHeader = req.headers['authorization'] || (req.query.key ? `Bearer ${req.query.key}` : null);
    if (authHeader !== `Bearer ${MASTER_KEY}`) {
      console.warn('[Cron] Unauthorized attempt to refresh leaderboard.');
      return res.status(401).json({ error: 'Unauthorized' });
    }
  }

  try {
    const source = req.query.source || 'cron';
    console.log(`[Cron] Manual leaderboard refresh triggered by ${source}...`);
    await leaderboardService.refreshCache(source);
    if (source === 'admin') {
      const key = req.query.key;
      return res.redirect(`/admin?key=${encodeURIComponent(key)}&refreshed=1`);
    }
    res.json({ status: 'Refresh success', timestamp: Date.now() });
  } catch (err) {
    console.error('[Cron] Refresh failed:', err.message);
    res.status(500).json({ error: 'Refresh failed' });
  }
});

/**
 * Endpoint for top 100 leaderboard suggestions
 */
app.get('/api/top-players', (req, res) => playerController.getTopPlayers(req, res));

/**
 * Main endpoint for player ELO and next rank info
 */
app.get('/api/elo/:username', (req, res) => playerController.getPlayerElo(req, res));


const isAdminCheckFullled = (key) => {
  if (!MASTER_KEY) return true;
  return key === MASTER_KEY;
};

/**
 * ADMIN ENDPOINT: Update Overlay Config
 */
app.post('/api/admin/update-config', async (req, res) => {
  const { min, max, allowed, key } = req.body;
  const isLocal = req.hostname === 'localhost' || req.hostname === '127.0.0.1';

  if (!isLocal && !isAdminCheckFullled(key)) {
    return res.status(401).send('<h1>Access Denied</h1>');
  }

  try {
    await adminService.updateOverlayConfig(min * 1000, max * 1000, allowed);
    console.log(`[ADMIN] ⚙️ Valve Config Updated: ${min}s to ${max}s | Allowed: ${allowed}`);
    res.redirect(`/admin?key=${encodeURIComponent(key || '')}&updated=1`);
  } catch (err) {
    res.status(500).send(`Error: ${err.message}`);
  }
});

/**
 * ADMIN ENDPOINT: Get Scrape Telemetry
 */
app.get('/api/admin/stats', async (req, res) => {
  const key = req.query.key || req.headers['authorization']?.replace('Bearer ', '');
  const isLocal = req.hostname === 'localhost' || req.hostname === '127.0.0.1';

  if (!isLocal && !isAdminCheckFullled(key)) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  try {
    const stats = await statsService.getAllStats();
    res.json(stats);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * ADMIN ENDPOINT: Reset Circuit Breaker Lockdown
 */
app.post('/api/admin/reset-lockdown', (req, res) => {
  const key = req.query.key || req.headers['authorization']?.replace('Bearer ', '');
  const isLocal = req.hostname === 'localhost' || req.hostname === '127.0.0.1';

  if (!isLocal && !isAdminCheckFullled(key)) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  securityService.resetLockdown();
  res.json({ status: 'Lockdown cleared', timestamp: Date.now() });
});

/**
 * ADMIN VIEW: Visual Dashboard
 */
app.get('/admin', async (req, res) => {
  const key = req.query.key;
  const isLocal = req.hostname === 'localhost' || req.hostname === '127.0.0.1';

  if (!isLocal && !isAdminCheckFullled(key)) {
    return res.status(401).send('<h1>Access Denied</h1><p>Master Key Required.</p>');
  }

  try {
    const [stats, config] = await Promise.all([
      statsService.getAllStats(),
      adminService.getOverlayConfig()
    ]);
    const lockdownRemaining = securityService.getLockdownRemaining();
    res.send(adminService.renderDashboard(stats, MASTER_KEY, key, config, lockdownRemaining));
  } catch (err) {
    res.status(500).send(`<h1>Error</h1><p>${err.message}</p>`);
  }
});

// Initialize leaderboard system (Background boot)
leaderboardService.initialize().catch(err => {
  console.error('[LeaderboardService] Boot failed:', err.message);
});

// Start server (Local environment)
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`\n🎮 Oli Tracker ELO server running at http://localhost:${PORT}\n`);
  });
}

module.exports = app;
