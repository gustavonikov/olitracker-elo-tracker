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
const crypto = require('crypto');

// Centralized Security Key: Favor ADMIN_SECRET, fallback to CRON_SECRET for compatibility
const MASTER_KEY = (process.env.ADMIN_SECRET || process.env.CRON_SECRET || '').trim();

/**
 * Utility to generate a unique HMAC signature for a player name.
 * Prevents unauthorized use by mapping a name to a unique verifiable key.
 */
function generateOverlaySignature(username) {
  if (!MASTER_KEY) return 'no-admin-key-set';
  return crypto.createHmac('sha256', MASTER_KEY)
    .update(username.toLowerCase())
    .digest('hex')
    .substring(0, 16);
}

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
  const source = req.query.source || 'web';
  const force = req.query.force === 'true';
  const providedKey = (req.query.key || '').trim();

  if (!username?.trim()) {
    return res.status(400).json({ error: 'Username is required' });
  }

  // --- External Logging & Context ---
  const location = Utils.formatLocation(req.headers);
  console.log(`[🔍 ${source.toUpperCase()}] Player: ${username} | ${location}`);

  // 1. Fetch current settings (Always needed for the response)
  const overlayConfig = await adminService.getOverlayConfig();
  
  // Robust check: normalize both names in the allowlist
  const allowedClean = (overlayConfig.allowedPlayers || []).map(p => p.trim().toLowerCase());
  const isAllowed = allowedClean.includes(username.toLowerCase());
  const validKey = generateOverlaySignature(username);

  // 2. SECURITY GUARD (Critical: Checked before Cache)
  if (source === 'overlay') {
    if (!isAllowed) {
      console.warn(`[Blocked] 🛡️ Unauthorized player for overlay: ${username}`);
      return res.status(403).json({ error: 'Player not authorized.', hibernation: true });
    }
    
    // 2.2 SIGNATURE CHECK
    // TEMPORARY: Legacy support for nazctrl until they update the OBS URL
    const isLegacyExemption = username.toLowerCase() === 'nazctrl';
    
    if (!isLegacyExemption && (!providedKey || providedKey !== validKey)) {
      console.warn(`[Security] 🚫 Invalid signature for ${username} overlay!`);
      return res.status(403).json({ error: 'Access Denied: Invalid Status Signature.' });
    }
  }

  // 3. CACHE CHECK
  const cacheKey = username.toLowerCase();
  const skipCache = force || source === 'admin';
  if (!skipCache && searchCache.has(cacheKey)) {
    const cached = searchCache.get(cacheKey);
    if (Date.now() - cached.timestamp < CONFIG.CACHE.SEARCH_RESULT_TTL) {
      // Clean up overlayConfig for the response
      const dynamicConfig = { ...overlayConfig };
      if (isAllowed) dynamicConfig.signature = validKey;
      return res.json({ ...cached.data, overlayConfig: dynamicConfig });
    }
  }

  // 4. SCRAPE NEW DATA
  try {
    const result = await playerService.getPlayerData(username, source);

    // Prepare response config
    let dynamicConfig = { ...overlayConfig };
    if (isAllowed) dynamicConfig.signature = validKey;

    const responseData = { ...result, overlayConfig: dynamicConfig };

    // Update Cache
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
    res.send(adminService.renderDashboard(stats, MASTER_KEY, key, config));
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
