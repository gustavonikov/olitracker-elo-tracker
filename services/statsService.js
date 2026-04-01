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
    for (const key of keys) {
      console.log(`[StatsService] Incrementing ${key}...`);
      
      // 1. Increment
      const incrRes = await fetch(KV_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${KV_TOKEN}` },
        body: JSON.stringify(['INCR', key])
      });
      const incrData = await incrRes.json();
      console.log(`[StatsService] INCR result for ${key}:`, incrData.result);
      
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

    if (keys.length === 0) return { message: 'No stats records found yet.' };

    // 2. Get values for all keys in one batch (MGET is not available in REST pipeline directly easily, but we can do multiple GETs)
    const pipeline = keys.map(k => ['GET', k]);
    const valuesRes = await fetch(KV_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${KV_TOKEN}` },
      body: JSON.stringify(pipeline)
    });
    const valuesResult = await valuesRes.json();

    // 3. Structure the data
    const stats = {
      daily: {},
      hourly: {}
    };

    keys.forEach((key, i) => {
      const parts = key.split(':'); // stats, scrapes, interval, time, source, method
      const interval = parts[2];
      const time = parts[3];
      const source = parts[4];
      const method = parts[5];
      const count = parseInt(valuesResult[i].result || '0', 10);

      if (!stats[interval][time]) stats[interval][time] = {};
      if (!stats[interval][time][source]) stats[interval][time][source] = {};
      
      stats[interval][time][source][method] = count;
    });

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
