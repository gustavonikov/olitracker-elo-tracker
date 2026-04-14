/**
 * statsService.js (V4.1 - Zero-Redis Tax Edition)
 * Optimized for Vercel KV (Upstash) Free Tier limits.
 * Reduces Redis command consumption by ~70% using Pipelining and On-Demand syncing.
 */

const logger = require('../utils/logger');
const kvStore = require('../utils/kvStore');
const scraperFetcher = require('./dataResolver/scraperFetcher');
const Utils = require('../utils/utils');

// Local cache to avoid redundant calls in the same execution cycle
const localExpCache = new Set();
let localActiveCount = 0;
let lastConcurrencyUpdate = 0;

/**
 * Returns today's date string in YYYY-MM-DD format.
 */
const getTodayStr = () => {
  return new Date().toISOString().split('T')[0];
};

/**
 * Records a data fetch attempt and updates daily counters.
 * Source-agnostic: covers both API and scraper fetch paths.
 *
 * @param {string} [source='unknown'] - Request origin (e.g., 'overlay', 'web', 'cron').
 * @param {string} [method='player'] - Fetch type ('player' or 'leaderboard').
 * @param {string|null} [identifier=null] - Optional player username being fetched.
 * @param {'api'|'scraper'} [fetchMethod=null] - The specific delivery method used.
 * @returns {Promise<void>}
 * @async
 */
async function recordDataFetch(source = 'unknown', method = 'player', identifier = null, fetchMethod = null) {
  if (!kvStore.isConfigured()) return;

  const today = getTodayStr();
  const hour = new Date().getUTCHours().toString().padStart(2, '0');
  const key = `stats:v2:data:${today}`;
  const field = `H:${hour}:${source}:${method}`;
  const MONTH_IN_SECONDS = 2678400; // 31 days

  try {
    const pipe = [
      ['HINCRBY', key, field, '1'],
      ['HINCRBY', 'stats:v2:dailyScrapes', today, '1']
    ];

    // [V6.4] Method-Specific Telemetry (API Hits vs Scraper Fallbacks)
    if (fetchMethod) {
      const methodField = `M:${hour}:${source}:${fetchMethod.toLowerCase()}`;
      pipe.push(['HINCRBY', key, methodField, '1']);
    }

    await kvStore.pipeline(pipe);

    if (method === 'player' && identifier) {
      const cleanIdentifier = identifier.trim();
      const activeKey = `stats:v2:active:${today}`;
      await kvStore.pipeline([
        ['HINCRBY', 'stats:v2:playerScrapes', today, '1'],
        ['SADD', activeKey, cleanIdentifier]
      ]);

      if (!localExpCache.has(activeKey)) {
        kvStore.run(['EXPIRE', activeKey, MONTH_IN_SECONDS.toString()]).catch(() => { });
        localExpCache.add(activeKey);
      }
    }

    if (!localExpCache.has(key)) {
      kvStore.run(['EXPIRE', key, MONTH_IN_SECONDS.toString()]).catch(() => { });
      localExpCache.add(key);
    }
  } catch (err) {
    logger.warn(`[StatsService] recordDataFetch failed: ${err.message}`);
  }
}

/**
 * Records a heartbeat from an overlay instance to track concurrency.
 * 
 * @param {string} identifier - Player username.
 * @param {string} [platform='UNKNOWN'] - Streaming platform.
 * @returns {Promise<void>}
 * @async
 */
async function recordOverlayActivity(identifier, platform = 'UNKNOWN') {
  if (!kvStore.isConfigured() || !identifier) return;

  const now = Date.now();
  const key = 'stats:v2:activeOverlays';
  const member = `${identifier}:${platform.toLowerCase()}`;

  try {
    await kvStore.zadd(key, now, member);
  } catch (err) {
    logger.error(`[StatsService] recordOverlayActivity failed: ${err.message}`);
  }
}

/**
 * Aggregates all telemetry metrics for the Admin Dashboard.
 * Consolidates hourly data, live sessions, and error logs into one payload.
 * 
 * @returns {Promise<Object>} Object containing all statistics and metrics.
 * @async
 */
async function getAllStats() {
  if (!kvStore.isConfigured()) return { error: 'KV not configured' };

  const now = Date.now();
  const today = getTodayStr();
  const yesterday = new Date(now - 86400000).toISOString().split('T')[0];
  const concurrencyWindow = 300000; // 5 minutes

  try {
    const results = await kvStore.pipeline([
      ['hgetall', 'stats:v2:dailyScrapes'],
      ['hgetall', 'stats:v2:playerScrapes'],
      ['hgetall', 'stats:v2:totals'],
      ['zrevrangebyscore', 'stats:v2:activeOverlays', '+inf', '-inf', 'WITHSCORES'],
      ['lrange', 'stats:v2:recent_errors', '0', '19'],
      ['smembers', `stats:v2:active:${today}`],
      ['smembers', `stats:v2:active:${yesterday}`],
      ['zrange', 'stats:v2:tracked_players', '0', '-1'],
      ['hgetall', `stats:v2:data:${today}`],
      ['hgetall', `stats:v2:data:${yesterday}`],
      ['zremrangebyscore', 'stats:v2:activeOverlays', '-inf', now - concurrencyWindow] // PIGGYBACKED CLEANUP
    ]);

    const dailyScrapes = kvStore.redisArrayToObject(results[0]?.result);
    const playerScrapes = kvStore.redisArrayToObject(results[1]?.result);
    const totals = kvStore.redisArrayToObject(results[2]?.result);
    const activeOverlaysRaw = results[3]?.result || [];
    const errorLogRaw = results[4]?.result || [];
    const activeTodayRaw = results[5]?.result || [];
    const activeYesterdayRaw = results[6]?.result || [];
    const trackedPlayers = results[7]?.result || [];
    const dataToday = kvStore.redisArrayToObject(results[8]?.result);
    const dataYesterday = kvStore.redisArrayToObject(results[9]?.result);

    // 1. Process Hourly Stats (Last 48 Hours)
    const hourly = {};
    const processData = (data, dateStr) => {
      Object.entries(data).forEach(([field, val]) => {
        if (!field.startsWith('H:') && !field.startsWith('M:')) return;

        const segments = field.split(':');
        if (segments.length < 4) return; // Basic safety

        const hour = segments[1];
        const source = segments[2];
        const timeKey = `${dateStr}T${hour}:00:00Z`;

        if (!hourly[timeKey]) hourly[timeKey] = {};

        // Normalizar Display Source (Ex: overlay -> Overlay)
        let displaySource = source.charAt(0).toUpperCase() + source.slice(1);
        if (source === 'cron') displaySource = 'Cron (Auto)';
        if (source === 'manual') displaySource = 'Manual (Btn)';
        if (source === 'auto-sync') displaySource = 'Auto-Sync';

        // Garantir inicialização do balde
        if (!hourly[timeKey][displaySource]) {
          hourly[timeKey][displaySource] = { total: 0, api: 0, scraper: 0 };
        }

        const numericVal = parseInt(val, 10) || 0;

        if (field.startsWith('H:')) {
          hourly[timeKey][displaySource].total += numericVal;
        } else if (field.startsWith('M:')) {
          const fetchMethod = segments[3].toLowerCase();
          if (fetchMethod === 'api') hourly[timeKey][displaySource].api += numericVal;
          if (fetchMethod === 'scraper') hourly[timeKey][displaySource].scraper += numericVal;
        }
      });
    };

    processData(dataToday, today);
    processData(dataYesterday, yesterday);

    // 2. Calculate Dashboard Summary (Last 48 Hours)
    const stats48h = { lookup: 0, overlay: 0, total: 0, slots: 0 };
    Object.values(hourly).forEach(sources => {
      stats48h.slots++;
      stats48h.lookup += (sources['Lookup']?.total || 0);
      stats48h.overlay += (sources['Overlay']?.total || 0);
      stats48h.total += Object.values(sources).reduce((a, b) => a + (b.total || 0), 0);
    });

    const divisor = stats48h.slots || 1;
    const summary = {
      daily_avg: Math.round(Object.values(dailyScrapes).reduce((a, b) => a + parseInt(b), 0) / (Object.keys(dailyScrapes).length || 1)),
      total_48h_scrapes: stats48h.total,
      avg_48h_hourly: Math.round(stats48h.total / divisor),
      lookup_48h_avg: Math.round(stats48h.lookup / divisor),
      overlay_48h_avg: Math.round(stats48h.overlay / divisor),
      lookup_48h_total: stats48h.lookup,
      overlay_48h_total: stats48h.overlay
    };

    // 3. Process Live Overlays
    const uniquePlayers = new Set();
    const instanceBreakdown = { twitch: 0, tiktok: 0, other: 0, members: [] };

    for (let i = 0; i < (activeOverlaysRaw || []).length; i += 2) {
      const member = activeOverlaysRaw[i];
      const timestamp = parseInt(activeOverlaysRaw[i + 1], 10);

      if (now - timestamp < concurrencyWindow && member && member.includes(':')) {
        const [player, platform] = member.split(':');
        uniquePlayers.add(player.toLowerCase());
        const plat = platform.toLowerCase();
        if (instanceBreakdown[plat] !== undefined) instanceBreakdown[plat]++;
        else instanceBreakdown.other++;
        instanceBreakdown.members.push(member);
      }
    }

    localActiveCount = uniquePlayers.size;
    lastConcurrencyUpdate = now;

    const allActive = [
      ...activeTodayRaw.map(n => n.trim().toLowerCase()),
      ...activeYesterdayRaw.map(n => n.trim().toLowerCase())
    ];

    // 4. Final Object (Mapped for adminDashboard.js compatibility)
    return {
      summary,
      hourly,
      activeToday: Array.from(new Set(allActive)).sort(),
      trackedPlayers,
      uniquePlayersCount: uniquePlayers.size,
      concurrentCount: Object.values(instanceBreakdown).filter(v => typeof v === 'number').reduce((a, b) => a + b, 0),
      concurrentBreakdown: instanceBreakdown,
      recentErrors: (errorLogRaw || []).map(e => {
        try { return JSON.parse(e); } catch { return { msg: 'Invalid Log', time: new Date().toISOString() }; }
      }).filter(e => {
        const isRecent = (now - new Date(e.time).getTime() < 172800000); // 48h
        if (!isRecent) {
          // [Q2] Physical Pruning: Remove old errors from Redis to keep database clean.
          // Using raw entry string for LREM to ensure exact match.
          // We don't await this to keep the dashboard response fast.
          const raw = JSON.stringify(e);
          kvStore.run(['LREM', 'stats:v2:recent_errors', '0', raw]).catch(() => { });
        }
        return isRecent;
      }),
      // Keep original keys for internal logic if needed
      dailyScrapes,
      playerScrapes,
      totals: { ...totals, totalScrapes: summary.total_48h_scrapes }
    };
  } catch (err) {
    logger.error(`[StatsService] getAllStats failed: ${err.message}`);
    throw err;
  }
}

/**
 * Returns the number of UNIQUE sessions (identifier:platform) active in the last N seconds.
 * OPTIMIZED: Uses local cache (30s) with Redis ZCOUNT fallback.
 * 
 * @param {number} [windowSeconds=300] - Window size in seconds.
 * @returns {Promise<number>} Count of active concurrent sessions.
 * @async
 */
async function getActiveConcurrencyCount(windowSeconds = 300) {
  const now = Date.now();

  // Use cache if fresh (< 30s)
  if (now - lastConcurrencyUpdate < 30000) {
    return localActiveCount;
  }

  try {
    // Fallback behavior: Use unique count as it's more stable for all logic
    return getActiveUniquePlayersCount(windowSeconds);
  } catch {
    return localActiveCount;
  }
}

/**
 * Returns the number of UNIQUE players active in the last N seconds.
 * 
 * @param {number} [windowSeconds=300] - Window size in seconds.
 * @returns {Promise<number>} Count of unique active players.
 * @async
 */
async function getActiveUniquePlayersCount(windowSeconds = 300) {
  const now = Date.now();
  const windowMs = windowSeconds * 1000;

  // Use cache if fresh (< 30s)
  if (now - lastConcurrencyUpdate < 30000) {
    return localActiveCount;
  }

  try {
    // Fetch all sessions in the window to extract unique players
    // We use raw run command for ZRANGE with BYSCORE (Upstash/Vercel KV compatible)
    const members = await kvStore.run(['ZRANGE', 'stats:v2:activeOverlays', (now - windowMs).toString(), '+inf', 'BYSCORE']);

    if (!members || !Array.isArray(members)) {
      localActiveCount = 0;
      lastConcurrencyUpdate = now;
      return 0;
    }

    const uniquePlayers = new Set();
    members.forEach(member => {
      if (typeof member !== 'string') return;
      if (member.includes(':')) {
        uniquePlayers.add(member.split(':')[0].toLowerCase());
      } else {
        uniquePlayers.add(member.toLowerCase());
      }
    });

    localActiveCount = uniquePlayers.size;
    lastConcurrencyUpdate = now;
    return uniquePlayers.size;
  } catch (err) {
    logger.warn(`[StatsService] getActiveUniquePlayersCount failed: ${err.message}`);
    return localActiveCount;
  }
}

/**
 * Records critical errors (403/429) for security monitoring and circuit breaking.
 * 
 * @param {string} source - Request source.
 * @param {string} method - Operation type.
 * @param {number} code - HTTP status code.
 * @param {string} message - Error message snippet.
 * @param {string|null} [identifier=null] - Relevant player username.
 * @returns {Promise<void>}
 * @async
 */
async function recordError(source, method, code, message, identifier = null) {
  if (!kvStore.isConfigured()) return;
  if (code !== 403 && code !== 429) return;

  const today = getTodayStr();
  const hour = new Date().getUTCHours().toString().padStart(2, '0');
  const key = `stats:v2:data:${today}`;
  const field = `E:${hour}:${code}`;

  try {
    const errLog = JSON.stringify({
      time: new Date().toISOString(),
      source, code, player: identifier || '-',
      msg: message ? message.substring(0, 40) : 'Blocked'
    });

    await kvStore.pipeline([
      ['HINCRBY', key, field, '1'],
      ['LPUSH', 'stats:v2:recent_errors', errLog],
      ['LTRIM', 'stats:v2:recent_errors', '0', '19']
    ]);
  } catch { /* Silent fail */ }
}

// --- Tracking Management (Automated Sync) ---

const TRACKED_PLAYERS_KEY = 'stats:v2:tracked_players';

/**
 * Checks if a player is currently in the automated sync list.
 * 
 * @param {string} identifier - Player username.
 * @returns {Promise<boolean>} True if currently tracked.
 * @async
 */
async function isPlayerTracked(identifier) {
  if (!kvStore.isConfigured() || !identifier) return false;
  try {
    const score = await kvStore.run(['ZSCORE', TRACKED_PLAYERS_KEY, identifier.toLowerCase()]);
    return score !== null && score !== undefined;
  } catch { return false; }
}

/**
 * Adds a player to the automated sync list.
 * 
 * @param {string} identifier - Player username.
 * @returns {Promise<void>}
 * @async
 */
async function recordTrackedPlayer(identifier) {
  if (!kvStore.isConfigured() || !identifier) return;
  try {
    await kvStore.zadd(TRACKED_PLAYERS_KEY, Date.now(), identifier.toLowerCase());
  } catch { /* Silent fail */ }
}

/**
 * Retrieves the list of currently tracked players.
 * 
 * @returns {Promise<string[]>} Array of player usernames.
 * @async
 */
async function getTrackedPlayersList() {
  if (!kvStore.isConfigured()) return [];
  try {
    const res = await kvStore.zrange(TRACKED_PLAYERS_KEY, 0, -1);
    return res || [];
  } catch { return []; }
}

/**
 * Ghost Protocol Heartbeat logic. 
 * Sequentially pulses all players in the tracked_players list with stealthy jitter.
 * Minimalist version: No Redis telemetry, logs only.
 * 
 * @returns {Promise<void>}
 * @async
 */
async function pulseTrackedPlayers() {
  const players = await getTrackedPlayersList();

  if (!players || players.length === 0) {
    logger.info('[StatsService] 👻 No players discovered for pulse. Skipping.');
    return { count: 0 };
  }

  const startTime = Date.now();
  logger.info(`[StatsService] 👻 Starting Ghost Pulse for ${players.length} players...`);

  for (let i = 0; i < players.length; i++) {
    const username = players[i];

    // Fast Presence Jitter (4s - 8s)
    if (i > 0) {
      const jitter = Math.floor(Math.random() * (8000 - 4000 + 1)) + 4000;
      await Utils.sleep(jitter);
    }

    try {
      // Step 1: Initial Hit (Set session/cookies)
      await scraperFetcher.fetchPlayerPage(username);

      // Step 2: Dwell Time (Wait for session stabilization)
      await Utils.sleep(2000);

      // Step 3: Refresh Hit (Confirm presence)
      await scraperFetcher.fetchPlayerPage(username);

      logger.info(`[StatsService] 👣 Double-Pulse success: ${username} (${i + 1}/${players.length})`);
    } catch (err) {
      logger.warn(`[StatsService] ❌ Double-Pulse failed for ${username}: ${err.message}`);
    }
  }

  const duration = Math.round((Date.now() - startTime) / 1000);
  logger.info(`[StatsService] 🏁 Pulse sequence complete. Duration: ${duration}s`);
  return { count: players.length, duration };
}

module.exports = {
  recordDataFetch,
  recordOverlayActivity,
  recordError,
  getAllStats,
  getActiveUniquePlayersCount,
  getActiveConcurrencyCount,
  recordTrackedPlayer,
  getTrackedPlayersList,
  isPlayerTracked,
  pulseTrackedPlayers
};
