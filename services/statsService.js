/**
 * statsService.js (V2 - High Performance Edition)
 * Optimized for Vercel KV (Upstash) Free Tier limits.
 * Reduces Redis command consumption by ~60% using daily hashes.
 */

const CONFIG = require('../config/config');
const logger = require('../utils/logger');
const kvStore = require('../utils/kvStore');

// Local cache to avoid redundant EXPIRE/SADD calls in the same execution
const localExpCache = new Set();
const localActiveCache = new Set();

/**
 * Centralized KV runner for stats. Uses 1 retry by default to match legacy behavior.
 */
const fetchKV = async (cmd, retries = 1) => {
  try {
    return await kvStore.run(cmd, retries);
  } catch (err) {
    logger.error(`[StatsService] KV Error (${cmd[0]}): ${err.message}`);
    return null;
  }
};

const getTodayStr = () => {
  return new Date().toISOString().split('T')[0];
};

/**
 * Records a scrape attempt using a single HINCRBY command.
 */
async function recordScrape(source = 'unknown', method = 'player', identifier = null) {
  if (!kvStore.isConfigured()) return;

  const today = getTodayStr();
  const hour = new Date().getUTCHours().toString().padStart(2, '0');

  // Key: stats:v2:data:YYYY-MM-DD
  // Field: H:HH:SOURCE:METHOD (e.g. H:03:lookup:player)
  const key = `stats:v2:data:${today}`;
  const field = `H:${hour}:${source}:${method}`;

  try {
    // 1. Unified Increment (Both daily and hourly in one field increment)
    await fetchKV(['HINCRBY', key, field, 1]);

    // 1b. Persistent Daily Total (For the "Avg/Day" long-term card)
    await fetchKV(['HINCRBY', 'stats:v2:totals', today, 1]);
    
    // REDIS TAX HARDENING (V4.1): Keep daily search data for 31 days to support the 15-day search policy.
    const MONTH_IN_SECONDS = 2678400; // 31 days

    // 2. Manage expiration (Once per day instance)
    if (!localExpCache.has(key)) {
      await fetchKV(['EXPIRE', key, MONTH_IN_SECONDS]); 
      localExpCache.add(key);
    }

    // 3. Record active player today (Set) - Deduplicated via local cache to save Redis commands
    if (method === 'player' && identifier) {
      const activeKey = `stats:v2:active:${today}`;
      const cleanId = identifier.toLowerCase();
      const cacheKey = `${today}:${cleanId}`;

      if (!localActiveCache.has(cacheKey)) {
        await fetchKV(['SADD', activeKey, cleanId]);
        if (!localExpCache.has(activeKey)) {
          await fetchKV(['EXPIRE', activeKey, MONTH_IN_SECONDS]);
          localExpCache.add(activeKey);
        }
        localActiveCache.add(cacheKey); // Skip for this lambda execution
      }
    }
  } catch { /* Silent fail */ }
}

// Local memory cache for concurrency to save Redis tax
let localActiveCount = 0;
let lastConcurrencyUpdate = 0;

/**
 * Updates a sliding window of active players for real-time concurrency tracking.
 * Member format: identifier:platform (e.g. nikov:twitch)
 */
async function recordOverlayActivity(identifier, platform = 'UNKNOWN') {
  if (!kvStore.isConfigured() || !identifier) return;

  const now = Date.now();
  const key = 'stats:v2:concurrency';
  const member = `${identifier.toLowerCase()}:${platform.toLowerCase()}`;

  try {
    // 1. Add current user activity with platform
    await fetchKV(['ZADD', key, now, member]);

    // 2. Probabilistic cleanup of old entries
    const prob = CONFIG.OVERLAY.CLEANUP_PROBABILITY || 0.2;
    if (Math.random() < prob) {
      const windowMs = (CONFIG.OVERLAY.CONCURRENCY_WINDOW || 300) * 1000;
      const cutoff = now - windowMs;
      await fetchKV(['ZREMRANGEBYSCORE', key, '-inf', cutoff]);
    }
  } catch (err) {
    logger.error(`[StatsService] recordOverlayActivity failed for ${username}: ${err.message}`);
  }
}

/**
 * Returns a breakdown of active overlays by platform.
 * Returns { total: N, twitch: N, tiktok: N }
 */
async function getActiveOverlaysBreakdown(windowSeconds = CONFIG.OVERLAY.CONCURRENCY_WINDOW) {
  const now = Date.now();
  const cutoff = now - (windowSeconds * 1000);
  const key = 'stats:v2:concurrency';

  if (!kvStore.isConfigured()) return { total: 0, twitch: 0, tiktok: 0 };

  try {
    // 1. Clean up old entries first to ensure accurate count
    await fetchKV(['ZREMRANGEBYSCORE', key, '-inf', cutoff]);

    // 2. Fetch all current members in the window
    const res = await fetchKV(['ZRANGEBYSCORE', key, cutoff, '+inf']);
    const members = (res && res.json) ? (await res.json()).result : [];

    const breakdown = { total: members.length, twitch: 0, tiktok: 0, other: 0, members: members || [] };

    (members || []).forEach(m => {
      const platform = m.split(':')[1] || '';
      if (platform === 'twitch') breakdown.twitch++;
      else if (platform === 'tiktok') breakdown.tiktok++;
      else breakdown.other++;
    });

    // Update local cache
    localActiveCount = breakdown.total;
    lastConcurrencyUpdate = now;

    return breakdown;
  } catch {
    return { total: localActiveCount, twitch: 0, tiktok: 0, members: [] };
  }
}

/**
 * Returns the number of UNIQUE players (usernames) active in the last N seconds.
 * This is used for throttling logic to avoid penalizing a single user with multiple overlays.
 */
async function getActiveUniquePlayersCount(windowSeconds = CONFIG.OVERLAY.CONCURRENCY_WINDOW) {
  if (!kvStore.isConfigured()) return 0;

  const now = Date.now();
  const cutoff = now - (windowSeconds * 1000);
  const key = 'stats:v2:concurrency';

  try {
    // 1. Fetch all members in the window (format: "username:platform")
    const res = await fetchKV(['ZRANGEBYSCORE', key, cutoff, '+inf']);
    const members = (res && res.json) ? (await res.json()).result : [];

    if (!members || members.length === 0) return 0;

    // 2. Extract unique usernames
    const uniquePlayers = new Set();
    members.forEach(m => {
      const parts = m.split(':');
      if (parts[0]) uniquePlayers.add(parts[0].toLowerCase());
    });

    return uniquePlayers.size;
  } catch {
    return 0;
  }
}

/**
 * Returns the number of active sessions (identifier:platform pairs) in the last N seconds.
 * Includes a local memory cache to avoid hitting Redis on every single request.
 */
async function getActiveConcurrencyCount(windowSeconds = CONFIG.OVERLAY.CONCURRENCY_WINDOW) {
  const now = Date.now();

  // Return cached count if fresh enough
  if (now - lastConcurrencyUpdate < CONFIG.OVERLAY.CONCURRENCY_CACHE_TTL) {
    return localActiveCount;
  }

  if (!kvStore.isConfigured()) return 0;

  const cutoff = now - (windowSeconds * 1000);
  const key = 'stats:v2:concurrency';

  try {
    // Just use ZCOUNT for the total number of members (unique identifier:platform pairs)
    const res = await fetchKV(['ZCOUNT', key, cutoff, '+inf']);
    const count = (res && res.json) ? (await res.json()).result : 0;

    localActiveCount = parseInt(count) || 0;
    lastConcurrencyUpdate = now;

    return localActiveCount;
  } catch {
    return localActiveCount; // Fallback to last known count
  }
}

/**
 * Records critical errors (403/429) only to save Redis tax.
 */
async function recordError(source, method, code, message, identifier = null) {
  if (!kvStore.isConfigured()) return;

  // --- ONLY RECORD CRITICAL ERRORS ---
  if (code !== 403 && code !== 429) return;

  const today = getTodayStr();
  const hour = new Date().getUTCHours().toString().padStart(2, '0');
  const key = `stats:v2:data:${today}`;
  const field = `E:${hour}:${code}`;

  try {
    // Increment Error count
    await fetchKV(['HINCRBY', key, field, 1]);

    // Log detail to list (Only for criticals)
    const errLog = JSON.stringify({
      time: new Date().toISOString(),
      source, code, player: identifier || '-',
      msg: message ? message.substring(0, 40) : 'Blocked'
    });

    await fetchKV(['LPUSH', 'stats:v2:recent_errors', errLog]);
    await fetchKV(['LTRIM', 'stats:v2:recent_errors', 0, 4]);

  } catch { /* Silent fail */ }
}

/**
 * High-performance data consolidation.
 */
async function getAllStats() {
  if (!kvStore.isConfigured()) return { error: 'KV not configured' };

  try {
    const today = getTodayStr();
    // Ontem relativo ao dia ajustado do Brasil
    const yesterdayDate = new Date(new Date(today).getTime() - 86400000);
    const yesterday = yesterdayDate.toISOString().split('T')[0];

    // Commands to fetch today, yesterday, persistent totals and recent errors
    const [dataTodayRes, dataYestRes, totalsRes, activeRes, errorsRes] = await Promise.all([
      fetchKV(['HGETALL', `stats:v2:data:${today}`]),
      fetchKV(['HGETALL', `stats:v2:data:${yesterday}`]),
      fetchKV(['HGETALL', 'stats:v2:totals']),
      fetchKV(['SMEMBERS', `stats:v2:active:${today}`]),
      fetchKV(['LRANGE', 'stats:v2:recent_errors', 0, 4])
    ]);

    const resToday = (dataTodayRes && dataTodayRes.json) ? (await dataTodayRes.json()).result : [];
    const resYest = (dataYestRes && dataYestRes.json) ? (await dataYestRes.json()).result : [];
    const resTotals = (totalsRes && totalsRes.json) ? (await totalsRes.json()).result : [];
    const activeList = (activeRes && activeRes.json) ? (await activeRes.json()).result : [];
    const errorsList = (errorsRes && errorsRes.json) ? (await errorsRes.json()).result : [];

    const stats = {
      summary: {
        today_total: 0,
        today_errors: 0,
        daily_avg: 0,
        today_hourly_avg: 0,
        today_lookup_total: 0,
        today_lookup_avg: 0,
        today_overlay_total: 0,
        today_overlay_avg: 0
      },
      hourly: {},
      daily: {},
      activeToday: activeList || [],
      recentErrors: (errorsList || []).map(e => JSON.parse(e))
    };

    const todayHoursSet = new Set();

    let total_48h_scrapes = 0;
    let lookup_48h_total = 0;
    let overlay_48h_total = 0;

    const processHash = (rawData, dateStr) => {
      if (!rawData || !Array.isArray(rawData) || !dateStr) return;

      const months = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
      const dateParts = dateStr.split('-');
      if (dateParts.length < 3) return;

      const monthIdx = parseInt(dateParts[1], 10) - 1;
      if (isNaN(monthIdx) || !months[monthIdx]) return;

      for (let i = 0; i < rawData.length; i += 2) {
        const field = rawData[i];
        if (!field || typeof field !== 'string') continue;
        const count = parseInt(rawData[i + 1] || '0', 10);

        if (field.startsWith('H:')) {
          const parts = field.split(':');
          if (parts.length < 4) continue;

          const hour = parts[1];
          const src = parts[2];
          const method = parts[3];

          if (!hour || !src || hour === 'undefined') continue;

          const isoKey = `${dateStr}T${hour}:00:00Z`;
          if (!stats.hourly[isoKey]) stats.hourly[isoKey] = {};

          // Map to UI column names (More Specific V2.1)
          let col = 'Other';
          if (src === 'cron') col = 'Cron (Auto)';
          else if (src === 'boot') col = 'Boot';
          else if (src.startsWith('fallback_')) col = 'Auto-Sync';
          else if (src === 'web' && method === 'manual_btn') col = 'Manual (Btn)';
          else if (src === 'lookup' || src === 'web') col = 'Lookup';
          else if (src === 'overlay') col = 'Overlay';
          else if (src === 'compare') col = 'Compare';

          stats.hourly[isoKey][col] = (stats.hourly[isoKey][col] || 0) + count;

          // Accumulate 48h totals
          total_48h_scrapes += count;
          if (col === 'Lookup') lookup_48h_total += count;
          if (col === 'Overlay') overlay_48h_total += count;

          if (dateStr === today) {
            stats.summary.today_total += count;
            todayHoursSet.add(hour);
            if (col === 'Lookup') stats.summary.today_lookup_total += count;
            if (col === 'Overlay') stats.summary.today_overlay_total += count;
          }
        } else if (field.startsWith('E:')) {
          if (dateStr === today) stats.summary.today_errors += count;
        }
      }
    };

    processHash(resToday, today);
    processHash(resYest, yesterday);

    // Calculate long-term average and populate daily history
    let totalHistoricalSum = 0;
    let daysWithData = 0;
    if (resTotals) {
      const months = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
      for (let i = 0; i < resTotals.length; i += 2) {
        const dateStr = resTotals[i];
        const count = parseInt(resTotals[i + 1] || '0', 10);

        // Populate daily table for UI compatibility
        const [, m, d] = dateStr.split('-');
        const humanDate = `${d} ${months[parseInt(m) - 1]}`;
        stats.daily[humanDate] = { total: count };

        totalHistoricalSum += count;
        daysWithData++;
      }
    }

    const hoursPassedToday = new Date().getUTCHours() + 1;
    const todayHoursCount = Math.max(1, hoursPassedToday);

    stats.summary.today_hourly_avg = parseFloat((stats.summary.today_total / todayHoursCount).toFixed(1));
    stats.summary.today_lookup_avg = parseFloat((stats.summary.today_lookup_total / todayHoursCount).toFixed(1));
    stats.summary.today_overlay_avg = parseFloat((stats.summary.today_overlay_total / todayHoursCount).toFixed(1));

    stats.summary.total_48h_scrapes = total_48h_scrapes;
    stats.summary.avg_48h_hourly = parseFloat((total_48h_scrapes / 48).toFixed(1));

    stats.summary.lookup_48h_total = lookup_48h_total;
    stats.summary.lookup_48h_avg = parseFloat((lookup_48h_total / 48).toFixed(1));
    stats.summary.overlay_48h_total = overlay_48h_total;
    stats.summary.overlay_48h_avg = parseFloat((overlay_48h_total / 48).toFixed(1));

    stats.summary.daily_avg = daysWithData > 0 ? parseFloat((totalHistoricalSum / daysWithData).toFixed(2)) : stats.summary.today_total;

    // Add real-time concurrency for Admin Dashboard visibility
    stats.concurrentCount = await getActiveConcurrencyCount(CONFIG.OVERLAY.CONCURRENCY_WINDOW);
    stats.concurrentBreakdown = await getActiveOverlaysBreakdown(CONFIG.OVERLAY.CONCURRENCY_WINDOW);
    stats.uniquePlayersCount = await getActiveUniquePlayersCount(CONFIG.OVERLAY.CONCURRENCY_WINDOW);
    stats.trackedPlayers = await getTrackedPlayersList();

    return stats;
  } catch (err) {
    logger.error(`[StatsServiceV2] Consolidation failed: ${err.message}`);
    return { error: 'Telemetry v2 failure' };
  }
}

// --- VIP Tracking (Rastreamento de Histórico) ---

const VIP_KEY = 'stats:v2:tracked_players';
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Registers a player in the VIP tracking list (activate radar).
 * Uses ZADD with current timestamp as score ("last seen").
 * This is a permanent activation — expiry is managed by bootstrapVIPs/getTrackedPlayersList.
 */
async function recordTrackedPlayer(identifier) {
  if (!kvStore.isConfigured() || !identifier) return;
  try {
    await fetchKV(['ZADD', VIP_KEY, Date.now(), identifier.toLowerCase()]);
  } catch { /* Silent fail */ }
}

/**
 * Returns the full list of VIP-tracked players.
 * Automatically removes players inactive for more than 30 days before returning.
 */
async function getTrackedPlayersList() {
  if (!kvStore.isConfigured()) return [];
  try {
    const cutoff = Date.now() - THIRTY_DAYS_MS;
    // Remove stale players (inactive > 30 days)
    await fetchKV(['ZREMRANGEBYSCORE', VIP_KEY, '-inf', cutoff]);
    // Return remaining active players
    const res = await fetchKV(['ZRANGE', VIP_KEY, 0, -1]);
    return (res && res.json) ? ((await res.json()).result || []) : [];
  } catch {
    return [];
  }
}

/**
 * Checks if a player was active/searched on a specific date.
 * Single command (SISMEMBER) - Budget Friendly.
 */
async function checkPlayerActivity(identifier, dateStr) {
  if (!kvStore.isConfigured() || !identifier || !dateStr) return false;
  
  const cleanId = identifier.toLowerCase();
  const res = await fetchKV(['SISMEMBER', `stats:v2:active:${dateStr}`, cleanId]);

  if (res && res.json) {
    const data = await res.json();
    return data.result === 1 || data.result === true;
  }
  return false;
}

/**
 * Returns whether a specific player has the radar active.
 */
async function isPlayerTracked(identifier) {
  if (!kvStore.isConfigured() || !identifier) return false;
  try {
    const res = await fetchKV(['ZSCORE', VIP_KEY, identifier.toLowerCase()]);
    const score = (res && res.json) ? (await res.json()).result : null;
    return score !== null && score !== undefined;
  } catch {
    return false;
  }
}

/**
 * Bootstrap: migrates all players active today into the VIP tracking list.
 * Called once by a temporary admin endpoint to warm up the new system.
 */
async function bootstrapVIPs() {
  if (!kvStore.isConfigured()) return { migrated: 0 };
  const today = getTodayStr();
  try {
    const res = await fetchKV(['SMEMBERS', `stats:v2:active:${today}`]);
    const players = (res && res.json) ? ((await res.json()).result || []) : [];
    let migrated = 0;
    for (const name of players) {
      if (name) {
        await fetchKV(['ZADD', VIP_KEY, Date.now(), name.toLowerCase()]);
        migrated++;
      }
    }
    logger.info(`[StatsService] 🚀 Bootstrap VIPs: ${migrated} players migrated to tracked_players.`);
    return { migrated, players };
  } catch (err) {
    return { migrated: 0, error: err.message };
  }
}

/**
 * Removes a player from the VIP tracking list (deactivate radar).
 */
async function untrackPlayer(identifier) {
  if (!kvStore.isConfigured() || !identifier) return;
  try {
    await fetchKV(['ZREM', VIP_KEY, identifier.toLowerCase()]);
  } catch (err) {
    logger.warn(`[StatsService] Failed to untrack ${identifier}: ${err.message}`);
  }
}

module.exports = {
  fetchKV,
  recordScrape,
  recordOverlayActivity,
  getActiveConcurrencyCount,
  getActiveOverlaysBreakdown,
  getActiveUniquePlayersCount,
  recordError,
  getAllStats,
  recordTrackedPlayer,
  getTrackedPlayersList,
  untrackPlayer,
  isPlayerTracked,
  bootstrapVIPs,
  checkPlayerActivity
};
