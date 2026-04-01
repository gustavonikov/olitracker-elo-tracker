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
  const summary = stats.summary || {};
  
  res.send(`
    <!DOCTYPE html>
    <html lang="en">
      <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Oli Tracker - Scraper Admin</title>
        <style>
          :root { --p: #8b5cf6; --bg: #0a0a0a; --card: #141414; --border: #262626; --text: #f5f5f5; --sub: #a3a3a3; }
          body { font-family: -apple-system, system-ui, sans-serif; background: var(--bg); color: var(--text); padding: 40px; line-height: 1.5; margin: 0; }
          .container { max-width: 1000px; margin: 0 auto; }
          h1 { color: var(--p); font-size: 2rem; margin-bottom: 8px; }
          .subtitle { color: var(--sub); margin-bottom: 40px; font-size: 0.95rem; }
          
          .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 20px; margin-bottom: 40px; }
          .card { background: var(--card); padding: 24px; border-radius: 12px; border: 1px solid var(--border); box-shadow: 0 4px 12px rgba(0,0,0,0.5); }
          .card-label { font-size: 0.8rem; color: var(--sub); text-transform: uppercase; letter-spacing: 0.05em; font-weight: 600; margin-bottom: 8px; }
          .card-value { font-size: 2.2rem; font-weight: 700; color: var(--p); }
          
          h2 { font-size: 1.25rem; margin-bottom: 16px; border-left: 4px solid var(--p); padding-left: 12px; }
          table { width: 100%; border-collapse: collapse; background: var(--card); border-radius: 12px; overflow: hidden; border: 1px solid var(--border); margin-bottom: 40px; }
          th { background: #1c1c1c; text-align: left; padding: 14px 20px; font-size: 0.85rem; color: var(--sub); border-bottom: 1px solid var(--border); }
          td { padding: 14px 20px; border-bottom: 1px dotted var(--border); font-size: 0.9rem; font-variant-numeric: tabular-nums; }
          tr:hover td { background: #1a1a1a; }
          
          .source-tag { font-size: 0.75rem; padding: 2px 8px; border-radius: 4px; background: #333; color: #fff; margin-right: 5px; font-weight: 500; }
          .st-lookup { background: #1e3a8a; } .st-overlay { background: #3b0764; } .st-compare { background: #14532d; }
          
          .actions { background: #1a1523; border: 1px solid #4c1d95; padding: 24px; border-radius: 12px; display: flex; justify-content: space-between; align-items: center; }
          .btn { background: var(--p); color: white; text-decoration: none; padding: 12px 24px; border-radius: 8px; font-weight: 600; transition: transform 0.2s; }
          .btn:hover { transform: translateY(-2px); filter: brightness(1.1); }
          pre { background: #000; padding: 15px; border-radius: 8px; font-size: 0.8rem; color: #4ade80; overflow-x: auto; max-height: 300px; display: none; }
        </style>
      </head>
      <body>
        <div class="container">
          <h1>Scraper Telemetry Dashboard</h1>
          <p class="subtitle">Metrics tracked via Vercel KV (Redis). Automatic command pruning enabled.</p>
          
          <div class="grid">
            <div class="card">
              <div class="card-label">Total Today</div>
              <div class="card-value">${summary.today_total || 0}</div>
            </div>
            <div class="card">
              <div class="card-label">Avg Scrapes/Day</div>
              <div class="card-value">${summary.daily_avg || 0}</div>
            </div>
            <div class="card">
              <div class="card-label">Avg Scrapes/Hour (Today)</div>
              <div class="card-value">${summary.today_hourly_avg || 0}</div>
            </div>
          </div>

          <h2>Hourly Activity (Last 48 Hours)</h2>
          <table>
            <thead>
              <tr>
                <th>Time Bucket (UTC)</th>
                <th>Sources & Methods</th>
              </tr>
            </thead>
            <tbody>
              ${Object.entries(stats.hourly || {}).reverse().map(([time, sources]) => `
                <tr>
                  <td><strong>${time}</strong></td>
                  <td>
                    ${Object.entries(sources).map(([src, methods]) => `
                      <span class="source-tag st-${src}">${src.toUpperCase()}</span>
                      ${Object.entries(methods).map(([method, count]) => `
                        <span style="color:var(--sub)">${method}:</span> <strong>${count}</strong>
                      `).join('')}
                    `).join(' | ')}
                  </td>
                </tr>
              `).join('')}
              ${Object.keys(stats.hourly || {}).length === 0 ? '<tr><td colspan="2" style="text-align:center; padding: 40px; color:var(--sub);">No hourly data recorded yet.</td></tr>' : ''}
            </tbody>
          </table>

          <div class="actions">
            <div>
              <div style="font-weight:700; font-size:1.1rem">Manual Controls</div>
              <div style="color:var(--sub); font-size:0.85rem">Force a leaderboard update outside the cron schedule.</div>
            </div>
            <a href="/api/admin/refresh-leaderboard?key=${secret || key}" class="btn">Trigger Rank Refresh</a>
          </div>

          <div style="margin-top: 60px; text-align: center;">
            <button onclick="document.getElementById('raw-json').style.display = 'block'" style="background:transparent; border:none; color:var(--sub); cursor:pointer; font-size:0.8rem; text-decoration:underline;">View Raw JSON Data</button>
            <pre id="raw-json">${JSON.stringify(stats, null, 2)}</pre>
          </div>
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
