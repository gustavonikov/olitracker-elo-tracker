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

/**
 * CRON ENDPOINT: Triggered by Vercel Cron
 * Updates the global top 100 leaderboard cache in Vercel KV.
 * Has its own auth logic because it uses Bearer token from cron (not standard admin key).
 */
router.get('/refresh-leaderboard', async (req, res) => {
  // Security: requireAdminKey middleware (mounted in apiRoutes.js) already ensures 
  // that only MASTER_KEY, INTERNAL_KEY or a Admin JWT can reach this point.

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
 * CRON/INTERNAL ENDPOINT: Trigger Ghost Pulse for a SINGLE player.
 * Protected by requireAdminKey (ADMIN_SECRET or INTERNAL_KEY).
 * GET /api/admin/pulse-player/:username
 */
router.get('/pulse-player/:username', async (req, res) => {
  const { username } = req.params;
  const existingCookies = req.headers['x-pulse-cookies'] || null;

  try {
    const result = await statsService.pulsePlayer(username, existingCookies);
    
    if (result.success) {
      // Use standard Set-Cookie headers so curl -c/--cookie-jar can handle it natively
      if (result.cookies && Array.isArray(result.cookies)) {
        res.setHeader('Set-Cookie', result.cookies);
      }
      
      res.json({ 
        status: 'Success', 
        username,
        type: existingCookies ? 'refresh' : 'initial'
      });
    } else {
      res.status(500).json({ status: 'Error', error: result.error });
    }
  } catch (err) {
    logger.error(`[GhostPulse] Singular pulse failed for ${username}: ${err.message}`);
    res.status(500).json({ status: 'Error', error: err.message });
  }
});

/**
 * ADMIN ENDPOINT: Add a player to the Automated Sync List (Tracked).
 * POST /api/admin/track-player
 * Body: { username }
 */
router.post('/track-player', requireAdminKey, async (req, res) => {
  const { username } = req.body;
  if (!username) return res.status(400).json({ error: 'Username is required' });

  try {
    const name = username.toLowerCase();

    // 1. Add to the Tracked Sorted Set (ZSET)
    await recordTrackedPlayer(name);

    logger.info(`[ADMIN] 🎯 Player manually added to Sync List: ${name}`);
    res.json({ success: true, username: name, tracked: true });
  } catch (err) {
    logger.error(`[ADMIN] Failed to track player ${username}: ${err.message}`);
    res.status(500).json({ error: err.message });
  }
});

/**
 * CRON/INTERNAL ENDPOINT: Returns the Automated Sync List (Tracked Players) for GitHub Actions.
 * GET /api/admin/tracked-players
 */
router.get('/tracked-players', async (req, res) => {
  // Security: requireAdminKey middleware handles auth.
 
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
