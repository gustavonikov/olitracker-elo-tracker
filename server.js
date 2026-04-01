require('dotenv').config();
const express = require('express');
const path = require('path');
const CONFIG = require('./config/config');
const Utils = require('./utils/utils');
const leaderboardService = require('./services/leaderboardService');
const playerService = require('./services/playerService');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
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
    const source = req.query.source || 'admin';
    console.log(`[Cron] Manual leaderboard refresh triggered by ${source}...`);
    await leaderboardService.refreshCache(source);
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
  try {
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

  // --- Cache Check ---
  const cacheKey = username.toLowerCase();
  if (!skipCache && searchCache.has(cacheKey)) {
    const cached = searchCache.get(cacheKey);
    if (Date.now() - cached.timestamp < CONFIG.CACHE.SEARCH_RESULT_TTL) {
      return res.json(cached.data);
    }
  }

  // --- Fetch Data ---
  try {
    const result = await playerService.getPlayerData(username, source);
    
    // Store in cache (indexed by both input and canonical name)
    const cacheEntry = { timestamp: Date.now(), data: result };
    searchCache.set(username.toLowerCase(), cacheEntry);
    searchCache.set(result.username.toLowerCase(), cacheEntry);
    
    return res.json(result);

  } catch (err) {
    if (err.response?.status === 404) {
      return res.status(404).json({ error: `Hmm, we couldn't find "${username}".` });
    }
    console.error(`[API] Scrape failed for ${username}:`, err.message);
    return res.status(500).json({ error: 'Internal server error or Oli Tracker unavailable.' });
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
    const stats = await require('./services/statsService').getAllStats();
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

  const stats = await require('./services/statsService').getAllStats();
  
  res.send(`
    <html>
      <head>
        <title>Oli Tracker - Scraper Admin</title>
        <style>
          body { font-family: -apple-system, system-ui, sans-serif; background: #0a0a0a; color: #eee; padding: 40px; }
          h1 { color: #8b5cf6; }
          .card { background: #1a1a1a; padding: 20px; border-radius: 12px; border: 1px solid #333; margin-bottom: 20px; }
          pre { background: #000; padding: 15px; border-radius: 8px; overflow-x: auto; color: #4ade80; }
          .refresh-hint { color: #64748b; font-size: 0.85rem; }
        </style>
      </head>
      <body>
        <h1>Scraper Telemetry Dashboard</h1>
        <p class="refresh-hint">Metrics tracked via Vercel KV (Redis). Automatic command pruning enabled.</p>
        
        <div class="card">
          <h2>Summary (Raw JSON)</h2>
          <pre>${JSON.stringify(stats, null, 2)}</pre>
        </div>

        <div style="margin-top: 40px;">
          <a href="/api/admin/refresh-leaderboard?key=${secret}" style="color:#fbbf24; text-decoration:none; border: 1px solid #fbbf24; padding: 8px 16px; border-radius: 6px;">Trigger Manual Leaderboard Refresh</a>
        </div>
      </body>
    </html>
  `);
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
