/**
 * statsService.js (V2 - High Performance Edition)
 * Optimized for Vercel KV (Upstash) Free Tier limits.
 * Reduces Redis command consumption by ~60% using daily hashes.
 */

const KV_URL = process.env.KV_REST_API_URL || process.env.REDIS_REST_API_URL;
const KV_TOKEN = process.env.KV_REST_API_TOKEN || process.env.REDIS_REST_API_TOKEN;

const CONFIG = require('../config/config');

// Local cache to avoid redundant EXPIRE/SADD calls in the same execution
const localExpCache = new Set();
const localActiveCache = new Set();

const fetchKV = async (cmd, retries = 1) => {
  if (!KV_URL || !KV_TOKEN) return null;

  try {
    const res = await fetch(KV_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${KV_TOKEN}` },
      body: JSON.stringify(cmd)
    });

    if (!res.ok && retries > 0) {
      console.warn(`[KVStore] ${cmd[0]} failed (${res.status}). Retrying in 300ms...`);
      await new Promise(r => setTimeout(r, 300));
      return fetchKV(cmd, retries - 1);
    }
    return res;
  } catch (err) {
    if (retries > 0) {
      console.warn(`[KVStore] ${cmd[0]} network error. Retrying in 300ms...`);
      await new Promise(r => setTimeout(r, 300));
      return fetchKV(cmd, retries - 1);
    }
    console.error(`[KVStore] ${cmd[0]}: fetch response was null (network error or credentials invalid)`);
    return null;
  }
};

const getTodayStr = () => new Date().toISOString().split('T')[0];

/**
 * Records a scrape attempt using a single HINCRBY command.
 */
async function recordScrape(source = 'unknown', method = 'player', identifier = null) {
  if (!KV_URL || !KV_TOKEN) return;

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

    // 2. Manage expiration (Once per day instance)
    if (!localExpCache.has(key)) {
      await fetchKV(['EXPIRE', key, 172800]); // 48h
      localExpCache.add(key);
    }

    // 3. Record active player today (Set) - Deduplicated via local cache to save Redis commands
    if (method === 'player' && identifier) {
      const activeKey = `stats:v2:active:${today}`;
      const cacheKey = `${today}:${identifier}`;
      
      if (!localActiveCache.has(cacheKey)) {
        await fetchKV(['SADD', activeKey, identifier]);
        if (!localExpCache.has(activeKey)) {
          await fetchKV(['EXPIRE', activeKey, 172800]);
          localExpCache.add(activeKey);
        }
        localActiveCache.add(cacheKey); // Skip for this lambda execution
      }
    }
  } catch (err) { /* Silent fail */ }
}

// Local memory cache for concurrency to save Redis tax
let localActiveCount = 1;
let lastConcurrencyUpdate = 0;

/**
 * Updates a sliding window of active players for real-time concurrency tracking.
 * Uses a Redis Sorted Set (ZSET) where score = timestamp.
 */
async function recordOverlayActivity(identifier) {
  if (!KV_URL || !KV_TOKEN || !identifier) return;

  const now = Date.now();
  const key = 'stats:v2:concurrency';
  
  try {
    // 1. Add current user activity
    await fetchKV(['ZADD', key, now, identifier]);

    // 2. Clean up old entries (> 5 mins) to keep the set small
    // Only do this occasionally (1 in 5 requests) to save Redis tax
    if (Math.random() < 0.2) {
      const fiveMinsAgo = now - (5 * 60 * 1000);
      await fetchKV(['ZREMRANGEBYSCORE', key, '-inf', fiveMinsAgo]);
    }
  } catch (err) { /* Silent fail */ }
}

/**
 * Returns the number of unique players active in the last N seconds.
 * Includes a local memory cache to avoid hitting Redis on every single request.
 */
async function getActiveConcurrencyCount(windowSeconds = CONFIG.OVERLAY.CONCURRENCY_WINDOW) {
  const now = Date.now();

  // Return cached count if fresh enough
  if (now - lastConcurrencyUpdate < CONFIG.OVERLAY.CONCURRENCY_CACHE_TTL) {
    return localActiveCount;
  }

  if (!KV_URL || !KV_TOKEN) return 1;

  const cutoff = now - (windowSeconds * 1000);
  const key = 'stats:v2:concurrency';

  try {
    const res = await fetchKV(['ZCOUNT', key, cutoff, '+inf']);
    const count = (res && res.json) ? (await res.json()).result : 1;
    
    localActiveCount = Math.max(1, parseInt(count) || 1);
    lastConcurrencyUpdate = now;
    
    return localActiveCount;
  } catch (err) {
    return localActiveCount; // Fallback to last known count
  }
}

/**
 * Records critical errors (403/429) only to save Redis tax.
 */
async function recordError(source, method, code, message, identifier = null) {
  if (!KV_URL || !KV_TOKEN) return;
  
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

  } catch (err) { /* Silent fail */ }
}

/**
 * High-performance data consolidation.
 */
async function getAllStats() {
  if (!KV_URL || !KV_TOKEN) return { error: 'KV not configured' };

  try {
    const now = new Date();
    const today = now.toISOString().split('T')[0];
    const yesterday = new Date(now.getTime() - 86400000).toISOString().split('T')[0];
    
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
      summary: { today_total: 0, today_errors: 0, daily_avg: 0, today_hourly_avg: 0 },
      hourly: {},
      daily: {}, 
      activeToday: activeList || [],
      recentErrors: (errorsList || []).map(e => JSON.parse(e))
    };

    const processHash = (rawData, dateStr) => {
      if (!rawData || !Array.isArray(rawData) || !dateStr) return;
      
      const months = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
      const dateParts = dateStr.split('-');
      if (dateParts.length < 3) return;
      
      const day = dateParts[2];
      const monthIdx = parseInt(dateParts[1], 10) - 1;
      if (isNaN(monthIdx) || !months[monthIdx]) return;
      const humanDate = `${day} ${months[monthIdx]}`;

      for (let i = 0; i < rawData.length; i += 2) {
        const field = rawData[i];
        if (!field || typeof field !== 'string') continue;
        const count = parseInt(rawData[i+1] || '0', 10);
        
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
          if (dateStr === today) stats.summary.today_total += count;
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
        const count = parseInt(resTotals[i+1] || '0', 10);
        
        // Populate daily table for UI compatibility
        const [y, m, d] = dateStr.split('-');
        const humanDate = `${d} ${months[parseInt(m)-1]}`;
        stats.daily[humanDate] = { total: count };

        totalHistoricalSum += count;
        daysWithData++;
      }
    }

    const activeHoursCount = Object.keys(stats.hourly).length;
    stats.summary.today_hourly_avg = parseFloat((stats.summary.today_total / Math.max(1, activeHoursCount)).toFixed(1));
    stats.summary.daily_avg = daysWithData > 0 ? parseFloat((totalHistoricalSum / daysWithData).toFixed(2)) : stats.summary.today_total;
    
    // Add real-time concurrency for Admin Dashboard visibility
    stats.concurrentCount = await getActiveConcurrencyCount(CONFIG.OVERLAY.CONCURRENCY_WINDOW);

    return stats;
  } catch (err) {
    console.error('[StatsServiceV2] Consolidation failed:', err.message);
    return { error: 'Telemetry v2 failure' };
  }
}

module.exports = {
  fetchKV,
  recordScrape,
  recordOverlayActivity,
  getActiveConcurrencyCount,
  recordError,
  getAllStats
};
