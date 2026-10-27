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
const { DEFAULT_MODE, RANKED_MODES, isValidMode } = require('../config/rankedModes');
const logger = require('../utils/logger');

const MASTER_KEY = process.env.ADMIN_SECRET;

/**
 * CRON ENDPOINT: Triggered by Vercel Cron / cron-org
 * Updates the global leaderboard cache in Vercel KV for a ranked mode.
 * Query: ?mode=br|reload (default br — keeps the existing BR cron untouched).
 * Unknown mode → 400 (fail loud: a misconfigured cron must not silently refresh the wrong board).
 * Has its own auth logic because it uses Bearer token from cron (not standard admin key).
 */
router.get('/refresh-leaderboard', async (req, res) => {
  // Security: requireAdminKey middleware (mounted in apiRoutes.js) already ensures
  // that only MASTER_KEY, INTERNAL_KEY or a Admin JWT can reach this point.

  const source = req.query.source || 'cron';
  const rawMode = req.query.mode;
  const mode = rawMode === undefined ? DEFAULT_MODE : String(rawMode).toLowerCase();

  if (!isValidMode(mode)) {
    return res.status(400).json({ status: 'Refresh failed', error: `Invalid mode '${rawMode}'. Allowed: ${Object.keys(RANKED_MODES).join(', ')}` });
  }

  try {
    logger.info(`[Leaderboard] Sync triggered via ${source.toUpperCase()} (mode: ${mode})...`);
    await leaderboardService.forMode(mode).refreshCache(source);

    if (source === 'admin') {
      const key = req.query.key;
      return res.redirect(`/admin?key=${encodeURIComponent(key)}&refreshed=1`);
    }
    res.json({ status: 'Refresh success', mode, timestamp: Date.now() });
  } catch (err) {
    logger.error(`[Cron] Refresh failed (${source}, mode: ${mode}): ${err.message}`);
    // If it's a manual admin refresh, we redirect back with an error param
    if (source === 'admin') {
      const key = req.query.key;
      return res.redirect(`/admin?key=${encodeURIComponent(key)}&error=${encodeURIComponent(err.message)}`);
    }
    res.status(500).json({ status: 'Refresh failed', error: err.message });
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
 * Body: { apiMin, apiMax, apiStep, scraperMin, scraperMax, scraperStep, allowed, hibernated, key }
 * Values for min/max are in SECONDS from the form — converted to ms here.
 */
router.post('/update-config', requireAdminKey, async (req, res) => {
  const { apiMin, apiMax, apiStep, scraperMin, scraperMax, scraperStep, allowed, hibernated, key } = req.body;
  try {
    await adminService.updateOverlayConfig({
      apiMin: apiMin * 1000,
      apiMax: apiMax * 1000,
      apiStep,
      scraperMin: scraperMin * 1000,
      scraperMax: scraperMax * 1000,
      scraperStep,
      allowedPlayers: allowed,
      hibernatedPlayers: hibernated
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
 * ADMIN ENDPOINT: Start a new season by archiving current stats and initializing fresh keys.
 * Renames player:stats:{username} -> player:stats:{suffix}:{username} for all active profiles,
 * then writes empty stats for all tracked players.
 * Body: { suffix } — e.g. "c7s2"
 */
router.post('/archive-season', requireAdminKey, async (req, res) => {
  const { suffix } = req.body;
  if (!suffix) return res.status(400).json({ error: 'Suffix is required (e.g. c7s2)' });

  try {
    const result = await playerStatsService.archiveSeason(suffix);
    logger.info(`[ADMIN] 📦 Season archived as "${suffix}". Archived: ${result.archived}, Initialized: ${result.initialized}.`);
    res.json({ status: 'Success', suffix, ...result });
  } catch (err) {
    logger.error(`[ADMIN] archive-season failed: ${err.message}`);
    // Distinguish duplicate suffix (user error) from server error
    const isDuplicate = err.message.includes('already exists');
    res.status(isDuplicate ? 409 : 500).json({ error: err.message });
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
    const displayUser = req.user.displayUsername || req.user.username;
    res.send(adminService.renderDashboard(stats, MASTER_KEY, displayUser, config, lockdownRemaining, users));
  } catch (err) {
    res.status(500).send(`<h1>Error</h1><p>${err.message}</p>`);
  }
});

module.exports = router;
