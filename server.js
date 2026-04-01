require('dotenv').config();
const express = require('express');
const path = require('path');
const CONFIG = require('./config/config');
const Utils = require('./utils/utils');
const leaderboardService = require('./services/leaderboardService');
const playerService = require('./services/playerService');
const adminService = require('./services/adminService');
const statsService = require('./services/statsService');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
app.use(express.static(path.join(__dirname, 'public')));

// -- CACHE (Keeping localized for simplicity, but cleaner) --
const searchCache = new Map();

// -- ROUTES --

/**
 * CRON ENDPOINT: Triggered by Vercel Cron
 * Updates the global top 100 leaderboard cache in Vercel KV.
 */
app.get('/api/admin/refresh-leaderboard', async (req, res) => {
  // Optional: Security check if you define a CRON_SECRET in .env
  if (process.env.CRON_SECRET) {
    const authHeader = req.headers['authorization'] || (req.query.key ? `Bearer ${req.query.key}` : null);
    if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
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
app.get('/api/top-players', async (req, res) => {
  console.log('[API] /top-players hit');
  try {
    // Cache at the Edge (CDN) for 30 minutes
    res.setHeader('Cache-Control', 'public, s-maxage=1800, stale-while-revalidate=300');
    const players = await leaderboardService.getLeaderboardSuggestions();
    res.json(players);
  } catch (err) {
    console.error('[API] /top-players error:', err.message);
    res.status(500).json([]);
  }
});

/**
 * Main endpoint for player ELO and next rank info
 */
app.get('/api/elo/:username', async (req, res) => {
  const { username } = req.params;
  const skipCache = req.query.skipCache === '1';

  if (!username?.trim()) {
    return res.status(400).json({ error: 'Username is required' });
  }

  // --- External Logging & Context ---
  const source = req.query.source || 'web';
  const location = Utils.formatLocation(req.headers);
  console.log(`[🔍 ${source.toUpperCase()}] Player: ${username} | ${location}`);

  // Fetch current overlay config to "piggyback" on response
  const overlayConfig = await adminService.getOverlayConfig();

  // --- Cache Check ---
  const cacheKey = username.toLowerCase();
  if (!skipCache && searchCache.has(cacheKey)) {
    const cached = searchCache.get(cacheKey);
    if (Date.now() - cached.timestamp < CONFIG.CACHE.SEARCH_RESULT_TTL) {
      return res.json({ ...cached.data, overlayConfig });
    }
  }

  // --- Fetch Data ---
  try {
    const result = await playerService.getPlayerData(username, source);

    // Filter overlay config based on allowlist (for overlay source only)
    let dynamicConfig = { ...overlayConfig };
    if (source === 'overlay' && overlayConfig.allowedPlayers) {
      const isAllowed = overlayConfig.allowedPlayers.includes(username.toLowerCase());
      if (!isAllowed) {
        console.warn(`[Blocked] 🛡️ Overlay request for ${username} is not allowed.`);
        dynamicConfig.min = 0; // Trigger hibernation
        dynamicConfig.max = 0;
      }
    }

    const responseData = { ...result, overlayConfig: dynamicConfig };

    // Store in cache (indexed by both input and canonical name)
    const cacheEntry = { timestamp: Date.now(), data: result };
    searchCache.set(username.toLowerCase(), cacheEntry);
    searchCache.set(result.username.toLowerCase(), cacheEntry);

    return res.json(responseData);

  } catch (err) {
    if (err.response?.status === 404) {
      return res.status(404).json({ error: `Hmm, we couldn't find "${username}".` });
    }
    console.error(`[API] Scrape failed for ${username}:`, err.message);
    return res.status(500).json({ error: 'Internal server error or Oli Tracker unavailable.' });
  }
});

/**
 * ADMIN ENDPOINT: Update Overlay Config
 */
app.post('/api/admin/update-config', async (req, res) => {
  const secret = process.env.CRON_SECRET;
  const { min, max, allowed, key } = req.body;

  if (secret && key !== secret) {
    return res.status(401).send('<h1>Access Denied</h1>');
  }

  try {
    await adminService.updateOverlayConfig(min * 1000, max * 1000, allowed);
    console.log(`[ADMIN] ⚙️ Valve Config Updated: ${min}s to ${max}s | Allowed: ${allowed}`);
    res.redirect(`/admin?key=${encodeURIComponent(key)}&updated=1`);
  } catch (err) {
    res.status(500).send(`Error: ${err.message}`);
  }
});

/**
 * ADMIN ENDPOINT: Get Scrape Telemetry
 */
app.get('/api/admin/stats', async (req, res) => {
  const secret = process.env.CRON_SECRET;
  const key = req.query.key || req.headers['authorization']?.replace('Bearer ', '');

  if (secret && key !== secret) {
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
 * ADMIN VIEW: Visual Dashboard
 */
app.get('/admin', async (req, res) => {
  const secret = process.env.CRON_SECRET;
  const key = req.query.key;

  if (secret && key !== secret) {
    return res.status(401).send('<h1>Access Denied</h1><p>Master Key Required.</p>');
  }

  try {
    const [stats, config] = await Promise.all([
      statsService.getAllStats(),
      adminService.getOverlayConfig()
    ]);
    res.send(adminService.renderDashboard(stats, secret, key, config));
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
