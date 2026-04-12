const kv = require('../utils/kvStore');

/**
 * playerStatsService.js
 * 
 * Manages persistent ELO statistics for players, including:
 * - Seasonal Average Daily Gain
 * - All-time Peak Gain (Record)
 * - 30-day History
 */

/**
 * Gets or initializes stats for a player from Redis.
 * 
 * @param {string} username - Player username.
 * @returns {Promise<Object>} The player's seasonal stats object.
 * @async
 */
async function getPlayerStats(username) {
  const key = `player:stats:${username.toLowerCase()}`;
  const data = await kv.get(key);

  if (!data) {
    return {
      epicId: null,
      totalGain: 0,
      activeDays: 0,
      peak: { value: 0, date: null },
      history: [], // [{ date, gain, matches }]
      activationDate: null,
      activationTimestamp: null,
      lastUpdate: null
    };
  }

  return typeof data === 'string' ? JSON.parse(data) : data;
}

/**
 * Updates a player's stats based on a completed day's data.
 * Applies a day update to the stats object in-memory.
 * 
 * Peak is always recalculated by scanning the full history on each change, ensuring
 * it matches the final daily gain stored in chips and never reflects intraday highs
 * that were subsequently lost before day-close.
 * 
 * @param {Object} stats - The current stats object to be modified in-place.
 * @param {Object} day - The day data from the scraper/API.
 * @param {string} day.label - Human-readable date label (e.g. "April 3").
 * @param {string|number} day.netChange - Net ELO gain/loss string (e.g. "+3501").
 * @param {string|number} day.totalMatches - Total match count for the day.
 * @returns {boolean} True if any changes were applied to the stats object.
 */
function applyDayUpdate(stats, day) {
  const label = day.label;
  const gain = parseInt(day.netChange?.toString().replace(/[^+-\d]/g, '') || '0', 10);
  const matches = parseInt(day.totalMatches?.toString().replace(/\D/g, '') || '0', 10);

  if (!label || label === 'Live Session' || matches === 0) return false;

  const existingIndex = stats.history.findIndex(h => h.date === label);
  let changed = false;

  if (existingIndex !== -1) {
    const existing = stats.history[existingIndex];
    if (existing.gain !== gain || existing.matches !== matches) {
      const oldGain = existing.gain;
      stats.totalGain += (gain - oldGain);
      existing.gain = gain;
      existing.matches = matches;
      changed = true;
    }
  } else {
    stats.totalGain += gain;
    stats.activeDays += 1;
    stats.history.unshift({ date: label, timestamp: Date.now(), gain, matches: matches });

    // Set activation date if this is the first record (or it's currently missing)
    if (!stats.activationDate) {
      stats.activationDate = label;
      stats.activationTimestamp = Date.now();
    }

    changed = true;
  }

  if (changed) {
    // Dynamically recalculate peak from history so it perfectly matches the chips
    // This fixes the bug where an intraday loss leaves a mismatched 'peak' value higher than the final daily gain
    let maxGain = -Infinity;
    let maxDate = null;
    
    for (const h of stats.history) {
      if (h.gain > maxGain || maxDate === null) {
        maxGain = h.gain;
        maxDate = h.date;
      }
    }

    if (maxDate !== null) {
      stats.peak = { value: maxGain, date: maxDate };
    }

    stats.lastUpdate = Date.now();
  }

  return changed;
}

/**
 * Commits the stats object to Redis.
 * 
 * @param {string} username - Player username.
 * @param {Object} stats - The stats object to persist.
 * @returns {Promise<void>}
 * @async
 */
async function saveStats(username, stats) {
  await kv.set(`player:stats:${username.toLowerCase()}`, stats);
}

/**
 * Legacy wrapper: for backward compatibility or one-off updates.
 * Fetches stats, applies update, and saves if changed.
 * 
 * @param {string} username - Player username.
 * @param {Object} day - The day data to apply.
 * @returns {Promise<Object>} The updated stats object.
 * @async
 */
async function updateStats(username, day) {
  const stats = await getPlayerStats(username);
  if (applyDayUpdate(stats, day)) {
    await saveStats(username, stats);
  }
  return stats;
}

/**
 * Records a unique daily site visit for a player.
 * This is used for the "15 days of site activity" Radar renewal rule.
 * 
 * @param {string} username 
 * @returns {Promise<boolean>} - True if a new visit was recorded.
 */
async function recordSiteVisit(username) {
  const stats = await getPlayerStats(username);
  const today = new Date().toISOString().split('T')[0]; // YYYY-MM-DD

  if (!stats.siteActivity) stats.siteActivity = [];
  
  if (!stats.siteActivity.includes(today)) {
    stats.siteActivity.push(today);
    await saveStats(username, stats);
    return true;
  }
  return false;
}

/**
 * Batch deletes all player stats keys from Redis.
 * Uses SCAN to handle large numbers of keys without timing out.
 * 
 * @returns {Promise<number>} Number of deleted keys.
 * @async
 */
async function resetAllSeasonalStats() {
  let cursor = '0';
  let deletedCount = 0;

  do {
    // Upstash SCAN returns [cursor, [keys]]
    const res = await kv.run(['SCAN', cursor, 'MATCH', 'player:stats:*', 'COUNT', '100']);
    if (!res) break;

    const [nextCursor, keys] = res;
    cursor = nextCursor;

    if (keys && keys.length > 0) {
      // Use UNLINK for async non-blocking deletion
      await kv.run(['UNLINK', ...keys]);
      deletedCount += keys.length;
    }
  } while (cursor !== '0');

  return deletedCount;
}

/**
 * Resets telemetry totals and active player logs in Redis.
 * 
 * @returns {Promise<boolean>} True if successful.
 * @async
 */
async function resetTelemetry() {
  // Clear the totals hash (Summary and Charts)
  await kv.run(['DEL', 'stats:v2:totals']);

  // Clear active/data keys for the current period
  let cursor = '0';
  do {
    const res = await kv.run(['SCAN', cursor, 'MATCH', 'stats:v2:*', 'COUNT', '100']);
    if (!res) break;
    const [nextCursor, keys] = res;
    cursor = nextCursor;
    if (keys && keys.length > 0) {
      await kv.run(['UNLINK', ...keys]);
    }
  } while (cursor !== '0');

  return true;
}

/**
 * Migrates all player data from an old name to a new one.
 * Transfers seasonal stats, history, and radar (VIP) status.
 * Deletes the old records after a successful transfer.
 * 
 * @param {string} oldName - Original username.
 * @param {string} newName - Target username.
 * @returns {Promise<{success: boolean, unchanged?: boolean}>} Result status.
 * @async
 */
async function migratePlayerData(oldName, newName) {
  if (!oldName || !newName) throw new Error('Missing old or new username');

  const oldLower = oldName.toLowerCase();
  const newLower = newName.toLowerCase();

  if (oldLower === newLower) return { success: true, unchanged: true };

  // 1. Migrate Seasonal Stats
  const oldStatsKey = `player:stats:${oldLower}`;
  const newStatsKey = `player:stats:${newLower}`;

  const stats = await kv.get(oldStatsKey);
  if (stats) {
    await kv.set(newStatsKey, stats);
    await kv.run(['DEL', oldStatsKey]);
  }

  // 2. Migrate Player Data Cache (Scraper results)
  const oldCacheKey = `player:cache:${oldLower}`;
  const newCacheKey = `player:cache:${newLower}`;
  const cache = await kv.get(oldCacheKey);
  if (cache) {
    await kv.set(newCacheKey, cache);
    await kv.run(['DEL', oldCacheKey]);
  }

  // 3. Migrate VIP / Radar Tracking
  const vipKey = 'stats:v2:tracked_players';
  const score = await kv.run(['ZSCORE', vipKey, oldLower]);

  if (score !== null && score !== undefined) {
    await kv.run(['ZADD', vipKey, score, newLower]);
    await kv.run(['ZREM', vipKey, oldLower]);
  }

  return { success: true };
}

/**
 * Permanently deletes all data for a specific player:
 * - Seasonal Stats / History
 * - Scraper Cache
 * - Radar (VIP) status
 * 
 * @param {string} username - Player username.
 * @returns {Promise<{success: boolean}>} Result status.
 * @async
 */
async function deletePlayerData(username) {
  if (!username) throw new Error('Username is required for deletion');
  const lowerName = username.toLowerCase();

  // 1. Delete Stats & Cache
  await Promise.all([
    kv.run(['DEL', `player:stats:${lowerName}`]),
    kv.run(['DEL', `player:cache:${lowerName}`])
  ]);

  // 2. Remove from Radar
  const vipKey = 'stats:v2:tracked_players';
  await kv.run(['ZREM', vipKey, lowerName]);

  return { success: true };
}

module.exports = {
  getPlayerStats,
  updateStats,
  applyDayUpdate,
  saveStats,
  resetAllSeasonalStats,
  resetTelemetry,
  migratePlayerData,
  deletePlayerData,
  recordSiteVisit
};
