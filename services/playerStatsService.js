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
 * Gets or initializes stats for a player.
 * @param {string} username 
 * @returns {Promise<Object>}
 */
async function getPlayerStats(username) {
  const key = `player:stats:${username.toLowerCase()}`;
  const data = await kv.get(key);
  
  if (!data) {
    return {
      totalGain: 0,
      activeDays: 0,
      peak: { value: 0, date: null },
      history: [], // [{ date, gain, matches }]
      activationDate: null, 
      lastUpdate: null
    };
  }
  
  return typeof data === 'string' ? JSON.parse(data) : data;
}

/**
 * Updates a player's stats based on a completed day's data.
 * Applies a day update to the stats object in-memory.
 * Returns true if changes were made.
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
    stats.history.unshift({ date: label, gain, matches: matches });
    
    // Set activation date if this is the first record (or it's currently missing)
    if (!stats.activationDate) {
      stats.activationDate = label;
    }
    
    changed = true;
  }

  if (changed) {
    if (gain > stats.peak.value) {
      stats.peak = { value: gain, date: label };
    }
    stats.lastUpdate = Date.now();
  }

  return changed;
}

/**
 * Commits the stats object to Redis.
 */
async function saveStats(username, stats) {
  await kv.set(`player:stats:${username.toLowerCase()}`, stats);
}

/**
 * Legacy wrapper: for backward compatibility or one-off updates.
 */
async function updateStats(username, day) {
  const stats = await getPlayerStats(username);
  if (applyDayUpdate(stats, day)) {
    await saveStats(username, stats);
  }
  return stats;
}

/**
 * Batch deletes all player stats keys from Redis.
 * Uses SCAN to handle large numbers of keys without timing out.
 */
async function resetAllSeasonalStats() {
  let cursor = '0';
  let deletedCount = 0;
  
  do {
    // Upstash SCAN returns [cursor, [keys]]
    const res = await kv.run(['SCAN', cursor, 'MATCH', 'player:stats:*', 'COUNT', '100']);
    if (!res) break;
    
    const [nextCursor, keys] = await res.json().then(j => j.result);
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
 * Resets telemetry totals and active player logs.
 */
async function resetTelemetry() {
  // Clear the totals hash (Summary and Charts)
  await kv.run(['DEL', 'stats:v2:totals']);
  
  // Clear active/data keys for the current period
  let cursor = '0';
  do {
    const res = await kv.run(['SCAN', cursor, 'MATCH', 'stats:v2:*', 'COUNT', '100']);
    if (!res) break;
    const [nextCursor, keys] = await res.json().then(j => j.result);
    cursor = nextCursor;
    if (keys && keys.length > 0) {
      await kv.run(['UNLINK', ...keys]);
    }
  } while (cursor !== '0');
  
  return true;
}

module.exports = {
  getPlayerStats,
  updateStats,
  applyDayUpdate,
  saveStats,
  resetAllSeasonalStats,
  resetTelemetry
};
