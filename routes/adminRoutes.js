const express = require('express');
const router = express.Router();

const leaderboardService = require('../services/leaderboardService');
const adminService = require('../services/adminService');
const statsService = require('../services/statsService');
const securityService = require('../services/securityService');
const UserService = require('../services/userService');
const playerStatsService = require('../services/playerStatsService');
const { fetchAndPersistEpicId } = require('../services/dataResolver/apiResolver');
const { recordTrackedPlayer, getTrackedPlayersList } = require('../services/statsService');
const { requireAdminKey } = require('../middlewares/auth');
const logger = require('../utils/logger');

const MASTER_KEY = process.env.ADMIN_SECRET;
const INTERNAL_KEY = process.env.INTERNAL_KEY;

/**
 * CRON ENDPOINT: Triggered by Vercel Cron
 * Updates the global top 100 leaderboard cache in Vercel KV.
 * Has its own auth logic because it uses Bearer token from cron (not standard admin key).
 */
router.get('/refresh-leaderboard', async (req, res) => {
  // Cron/Automation support: Accept MASTER_KEY or INTERNAL_KEY
  if (MASTER_KEY || INTERNAL_KEY) {
    const authHeader = req.headers['authorization']
      || (req.query.key ? `Bearer ${req.query.key}` : null);
    
    const isValid = authHeader === `Bearer ${MASTER_KEY}` || 
                    (INTERNAL_KEY && authHeader === `Bearer ${INTERNAL_KEY}`);

    if (!isValid) {
      logger.warn('[Cron] Unauthorized attempt to refresh leaderboard.');
      return res.status(401).json({ error: 'Unauthorized' });
    }
  }

  const source = req.query.source || 'cron';
  try {
    logger.info(`[Leaderboard] Sync triggered via ${source.toUpperCase()}...`);
    await leaderboardService.refreshCache(source);

    if (source === 'admin') {
      const key = req.query.key;
      return res.redirect(`/admin?key=${encodeURIComponent(key)}&refreshed=1`);
    }
    res.json({ status: 'Refresh success', timestamp: Date.now() });
  } catch (err) {
    logger.error(`[Cron] Refresh failed (${source}): ${err.message}`);
    // If it's a manual admin refresh, we redirect back with an error param
    if (source === 'admin') {
      const key = req.query.key;
      return res.redirect(`/admin?key=${encodeURIComponent(key)}&error=${encodeURIComponent(err.message)}`);
    }
    res.status(500).json({ status: 'Refresh failed', error: err.message });
  }
});

/**
 * ADMIN ENDPOINT: Add a player to Radar tracking list (VIP).
 * POST /api/admin/track-player
 * Body: { username }
 */
router.post('/track-player', requireAdminKey, async (req, res) => {
  const { username } = req.body;
  if (!username) return res.status(400).json({ error: 'Username is required' });

  try {
    const name = username.toLowerCase();
    
    // 1. Add to the VIP sorted set
    await recordTrackedPlayer(name);

    // 2. Initialize/Update stats with activation metadata
    const stats = await playerStatsService.getPlayerStats(name);
    if (!stats.activationTimestamp) {
      stats.activationTimestamp = Date.now();
      stats.activationDate = new Date().toLocaleDateString('en-US', { month: 'long', day: '2-digit' });
      stats.activationSource = 'admin'; // Track that it was manual!
      await playerStatsService.saveStats(name, stats);
    } else if (!stats.activationSource) {
      // If already active but no source, backfill it
      stats.activationSource = 'admin';
      await playerStatsService.saveStats(name, stats);
    }

    logger.info(`[ADMIN] 🎯 Player manually added to Radar: ${name}`);
    res.json({ success: true, username: name, tracked: true });
  } catch (err) {
    logger.error(`[ADMIN] Failed to track player ${username}: ${err.message}`);
    res.status(500).json({ error: err.message });
  }
});

/**
 * CRON ENDPOINT: Returns the VIP list for GitHub Actions to sync.
 * GET /api/admin/sync-active-list
 */
router.get('/sync-active-list', async (req, res) => {
  if (MASTER_KEY) {
    const authHeader = req.headers['authorization']
      || (req.query.key ? `Bearer ${req.query.key}` : null);
    if (authHeader !== `Bearer ${MASTER_KEY}`) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
  }
  try {
    const players = await getTrackedPlayersList();
    res.json({ players, count: players.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * ADMIN ENDPOINT: Update Two-Valve Overlay Config (Dynamic Valve V2)
 * Body: { apiMin, apiMax, apiStep, scraperMin, scraperMax, scraperStep, allowed, key }
 * Values for min/max are in SECONDS from the form — converted to ms here.
 */
router.post('/update-config', requireAdminKey, async (req, res) => {
  const { apiMin, apiMax, apiStep, scraperMin, scraperMax, scraperStep, allowed, key } = req.body;
  try {
    await adminService.updateOverlayConfig({
      apiMin: apiMin * 1000,
      apiMax: apiMax * 1000,
      apiStep,
      scraperMin: scraperMin * 1000,
      scraperMax: scraperMax * 1000,
      scraperStep,
      allowedPlayers: allowed
    });
    res.redirect(`/admin?key=${encodeURIComponent(key || '')}&updated=1`);
  } catch (err) {
    logger.error(`[ADMIN] update-config failed: ${err.message}`);
    res.status(500).send(`Error: ${err.message}`);
  }
});

/**
 * ADMIN ENDPOINT: Get Scrape Telemetry Stats
 */
router.get('/stats', requireAdminKey, async (req, res) => {
  try {
    const stats = await statsService.getAllStats();
    res.json(stats);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * ADMIN ENDPOINT: One-shot epicId seeder for existing registered players.
 * Resolves and persists epicIds for all registered players who don't have one yet.
 * Idempotent: safe to run multiple times — skips players that already have an epicId.
 * POST /api/admin/seed-epic-ids
 */
router.post('/seed-epic-ids', requireAdminKey, async (req, res) => {
  try {
    const users = await UserService.listUsers();
    const results = { seeded: [], skipped: [], failed: [] };

    for (const user of users) {
      if (!user.playerName) { results.skipped.push(user.username); continue; }

      // Respect skipEpicId flag — test/service accounts are excluded from seeding.
      if (user.skipEpicId) { results.skipped.push(`${user.username} [skipEpicId]`); continue; }

      // Idempotency check: skip if epicId is already in auth:users
      if (user.epicId) { results.skipped.push(user.playerName); continue; }

      try {
        await fetchAndPersistEpicId(user.playerName, user.username);
        results.seeded.push(user.playerName);
        logger.info(`[ADMIN] 🌱 epicId seeded for '${user.playerName}' (user: '${user.username}')`);
      } catch (seedErr) {
        results.failed.push({ player: user.playerName, reason: seedErr.message });
        logger.warn(`[ADMIN] ⚠️ Failed to seed epicId for '${user.playerName}': ${seedErr.message}`);
      }
    }

    logger.info(`[ADMIN] Seed complete — seeded: ${results.seeded.length}, skipped: ${results.skipped.length}, failed: ${results.failed.length}`);
    res.json({ success: true, ...results });
  } catch (err) {
    logger.error(`[ADMIN] seed-epic-ids failed: ${err.message}`);
    res.status(500).json({ error: err.message });
  }
});

/**
 * ADMIN ENDPOINT: Reset Circuit Breaker Lockdown
 */
router.post('/reset-lockdown', requireAdminKey, (req, res) => {
  securityService.resetLockdown();
  res.json({ status: 'Lockdown cleared', timestamp: Date.now() });
});

/**
 * ADMIN ENDPOINT: Permanent Seasonal Stats Reset
 */
router.post('/reset-season', requireAdminKey, async (req, res) => {
  try {
    const deletedCount = await playerStatsService.resetAllSeasonalStats();
    logger.info(`[ADMIN] 🧹 Seasonal Stats Reset! Deleted ${deletedCount} player profiles.`);
    res.json({ status: 'Success', deleted: deletedCount });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * ADMIN ENDPOINT: Monthly Telemetry Reset
 */
router.post('/reset-telemetry', requireAdminKey, async (req, res) => {
  try {
    await playerStatsService.resetTelemetry();
    logger.info('[ADMIN] 📊 Telemetry Reset! Dashboard metrics cleared.');
    res.json({ status: 'Success' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * ADMIN ENDPOINT: Migrate player data (old username to new username)
 */
router.post('/migrate-player', requireAdminKey, async (req, res) => {
  const { oldName, newName } = req.body;
  try {
    const result = await playerStatsService.migratePlayerData(oldName, newName);
    logger.info(`[ADMIN] 🔄 Player Migrated: ${oldName} ➔ ${newName}`);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * ADMIN ENDPOINT: Reset/Delete single player data
 */
router.post('/delete-player', requireAdminKey, async (req, res) => {
  const { username } = req.body;
  try {
    const result = await playerStatsService.deletePlayerData(username);
    logger.info(`[ADMIN] 🧹 Player Deleted: ${username}`);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * ADMIN ENDPOINT: Create/Update User
 */
router.post('/users', requireAdminKey, async (req, res) => {
  const { username, password, playerName, role } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'Username and password are required' });
  
  try {
    const result = await UserService.upsertUser(username, password, playerName || '', role || 'player');
    if (result.success) {
      res.json({ success: true, message: `User '${username}' created/updated.` });
    } else {
      res.status(400).json({ error: result.error || 'Failed to upsert user.' });
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * ADMIN ENDPOINT: Update User Player Name
 */
router.patch('/users/:username/player', requireAdminKey, async (req, res) => {
  const { username } = req.params;
  const { playerName } = req.body;
  
  try {
    const result = await UserService.updateUserPlayerName(username, playerName);
    if (result.success) {
      res.json({ success: true, message: `Updated linked player for '${username}'.` });
    } else {
      res.status(400).json({ error: result.error || 'Failed to update user.' });
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * ADMIN ENDPOINT: Delete User
 */
router.delete('/users/:username', requireAdminKey, async (req, res) => {
  const { username } = req.params;
  if (username.toLowerCase() === 'nikov') return res.status(400).json({ error: 'Cannot delete root admin.' });
  
  try {
    const success = await UserService.deleteUser(username);
    if (success) {
      res.json({ success: true, message: `User '${username}' deleted.` });
    } else {
      res.status(500).json({ error: 'Failed to delete user.' });
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * ADMIN VIEW: Visual Dashboard
 */
router.get('/', requireAdminKey, async (req, res) => {
  try {
    const [stats, config, users] = await Promise.all([
      statsService.getAllStats(),
      adminService.getOverlayConfig(),
      UserService.listUsers()
    ]);
    const lockdownRemaining = securityService.getLockdownRemaining();
    res.send(adminService.renderDashboard(stats, MASTER_KEY, req.user.username, config, lockdownRemaining, users));
  } catch (err) {
    res.status(500).send(`<h1>Error</h1><p>${err.message}</p>`);
  }
});

module.exports = router;
