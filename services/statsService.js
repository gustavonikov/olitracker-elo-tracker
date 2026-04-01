/**
 * statsService.js - Telemetry for monitoring outbound scraping frequency.
 * Uses Vercel KV (Redis) to store counters by source, interval, and method.
 */

// Credentials logic (Parity with leaderboardService)
let KV_URL = process.env.KV_REST_API_URL || process.env.REDIS_REST_API_URL;
let KV_TOKEN = process.env.KV_REST_API_TOKEN || process.env.REDIS_REST_API_TOKEN;

// Auto-parse REDIS_URL if REST variables are missing
if (!KV_URL && process.env.REDIS_URL) {
  try {
    const parsed = new URL(process.env.REDIS_URL);
    KV_URL = `https://${parsed.hostname}`;
    KV_TOKEN = parsed.password;
  } catch (err) { /* Silent ignore */ }
}

// In-memory cache to avoid redundant EXPIRE commands in the same lambda execution
const expirationCache = new Set();

/**
 * Increments scrape counters for a specific source and method.
 * @param {string} source - 'web', 'lookup', 'overlay', 'cron', etc.
 * @param {string} method - 'player' (scrapePlayerElo) or 'leaderboard' (scrapeTopPlayers)
 */
async function recordScrape(source = 'unknown', method = 'player') {
  if (!KV_URL || !KV_TOKEN) return;

  const now = new Date();
  const dateStr = now.toISOString().split('T')[0]; // YYYY-MM-DD
  const hourStr = now.toISOString().split(':')[0].replace('T', '_'); // YYYY-MM-DD_HH

  const keys = [
    `stats:scrapes:daily:${dateStr}:${source}:${method}`,
    `stats:scrapes:hourly:${hourStr}:${source}:${method}`
  ];

  try {
    // Execute commands independently
    for (const key of keys) {
      // 1. Increment
      const incrRes = await fetch(KV_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${KV_TOKEN}` },
        body: JSON.stringify(['INCR', key])
      });
      
      // 2. Expire (Only if not already cached in this instance)
      if (!expirationCache.has(key)) {
        const ttl = key.includes('daily') ? 2592000 : 172800;
        await fetch(KV_URL, {
          method: 'POST',
          headers: { Authorization: `Bearer ${KV_TOKEN}` },
          body: JSON.stringify(['EXPIRE', key, ttl])
        });
        expirationCache.add(key);
      }
    }

    // 3. Record active player today (Set with Auto-expiration)
    if (method === 'player' && identifier) {
      const activeKey = `stats:active_players:${getDailyKey()}`;
      // Step A: Add to daily set (Redis Set handles de-duplication)
      await fetch(KV_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${KV_TOKEN}` },
        body: JSON.stringify(['SADD', activeKey, identifier])
      });
      // Step B: Set expiration to 24h (86400) - Only needed once but safe to repeat
      await fetch(KV_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${KV_TOKEN}` },
        body: JSON.stringify(['EXPIRE', activeKey, 86400])
      });
    }
  } catch (err) {
    console.warn(`[StatsService] Telemetry failed [${source}/${method}]:`, err.message);
  }
}

/**
 * Fetches all telemetry keys from Redis to build a consolidated report.
 */
async function getAllStats() {
  if (!KV_URL || !KV_TOKEN) return { error: 'KV Store not configured' };

  try {
    // 1. Get all stats keys
    const scanRes = await fetch(KV_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${KV_TOKEN}` },
      body: JSON.stringify(['KEYS', 'stats:scrapes:*'])
    });
    const keysResult = await scanRes.json();
    const keys = keysResult.result || [];

    // Also fetch today's active players
    const activeKey = `stats:active_players:${getDailyKey()}`;
    const activeRes = await fetch(KV_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${KV_TOKEN}` },
      body: JSON.stringify(['SMEMBERS', activeKey])
    });
    const activeList = await activeRes.json();

    // 2. Fetch values for all keys in a single MGET call
    const valuesRes = await fetch(KV_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${KV_TOKEN}` },
      body: JSON.stringify(['MGET', ...keys])
    });
    const valuesResult = await valuesRes.json();
    const values = valuesResult.result || [];

    // 3. Structure the data and build summaries
    const stats = {
      daily: {},
      hourly: {},
      summary: {
        total_scrapes: 0,
        daily_avg: 0,
        today_hourly_avg: 0,
        today_total: 0
      },
      activeToday: activeList.result || []
    };

    const todayDateStr = new Date().toISOString().split('T')[0];
    const currentHour = new Date().getUTCHours() + 1; // 1-24 grouping

    keys.forEach((key, i) => {
      const parts = key.split(':');
      const interval = parts[2];
      const time = parts[3];
      const source = parts[4];
      const method = parts[5];
      const count = parseInt(values[i] || '0', 10);

      if (!stats[interval][time]) stats[interval][time] = {};
      if (!stats[interval][time][source]) stats[interval][time][source] = {};
      
      stats[interval][time][source][method] = count;

      // Accumulate for summary
      if (interval === 'daily') {
        stats.summary.total_scrapes += count;
        if (time === todayDateStr) {
          stats.summary.today_total += count;
        }
      }
    });

    // 4. Calculate final averages
    const daysFound = Object.keys(stats.daily).length;
    if (daysFound > 0) {
      stats.summary.daily_avg = parseFloat((stats.summary.total_scrapes / daysFound).toFixed(2));
    }
    
    // Hourly avg for TODAY only
    stats.summary.today_hourly_avg = parseFloat((stats.summary.today_total / currentHour).toFixed(2));

    return stats;
  } catch (err) {
    console.error('[StatsService] Failed to fetch stats:', err.message);
    return { error: 'Failed to consolidate telemetry' };
  }
}

module.exports = {
  recordScrape,
  getAllStats
};
