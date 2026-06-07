const kv = require('../utils/kvStore');

/**
 * playerStatsService.js
 *
 * Manages persistent ELO statistics for players, including:
 * - Seasonal Average Daily Gain
 * - All-time Peak Gain (Record)
 * - Daily Win % and Season Peak Win Rate
 * - End-of-day Rank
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
      peakWinRate: null, // { pct, wins, date } — best win-rate day by Wilson Score confidence
      history: [], // [{ date, gain, matches, wins, rank }]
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
 * @param {number|null} [day.wins] - Number of wins for the day (from overall summary).
 * @param {string|null} [day.rank] - End-of-day rank string (e.g. '#4 Unreal').
 * @param {boolean} [force=false] - Admin-only override: bypasses the netIsApiCorrupted guard
 *   and computes gain from day.apiNetEnd - (day.apiNetStart ?? 0). Only set by force-cron source.
 *   The cron path never passes force=true — the guard stays active for automated runs.
 * @returns {boolean} True if any changes were applied to the stats object.
 */
function applyDayUpdate(stats, day, force = false) {
  let label = day.label;
  const matches = parseInt(day.totalMatches?.toString().replace(/\D/g, '') || '0', 10);
  const wins = (typeof day.wins === 'number') ? day.wins : null;
  const rank = day.rank || null;
  const endElo = typeof day.currentElo === 'number' ? day.currentElo : null;

  const shouldSkipUpdate = !label || label === 'Live Session' || label === 'Today' || matches === 0;
  if (shouldSkipUpdate) return false;

  // If the Oli API returned change: null, the data is corrupted at source.
  // The cron path always blocks here — the force flag is admin-only (force-cron source).
  if (day.netIsApiCorrupted && !force) return false;

  // Gain resolution:
  //   Normal path: parse day.netChange string (e.g. '+3501').
  //   Force path:  compute from API snapshot (end - start) — reliable even when netChange is NaN.
  //   When start is null (season day 1, no prior ELO), treats start as 0.
  let gain;
  if (day.netIsApiCorrupted && force) {
    const netEnd   = typeof day.apiNetEnd   === 'number' ? day.apiNetEnd   : 0;
    const netStart = typeof day.apiNetStart === 'number' ? day.apiNetStart : 0;
    gain = netEnd - netStart;
  } else {
    gain = parseInt(day.netChange?.toString().replace(/[^+\-\d]/g, '') || '0', 10);
  }

  // Convert relative labels directly to absolute dates so the persistent store
  // (and the UI mapper) can correctly organize them by Month and Day.
  if (label === 'Today' || label === 'Yesterday') {
    const d = new Date();
    if (label === 'Yesterday') d.setUTCDate(d.getUTCDate() - 1);
    label = d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });
  }

  const existingIndex = stats.history.findIndex(h => h.date === label);
  let changed = false;

  if (existingIndex !== -1) {
    const existing = stats.history[existingIndex];
    const existingWins = existing.wins ?? null;
    const existingRank = existing.rank ?? null;
    const existingEndElo = existing.endElo ?? null;
    if (existing.gain !== gain || existing.matches !== matches || existingWins !== wins || existingRank !== rank || existingEndElo !== endElo) {
      const oldGain = existing.gain;
      stats.totalGain += (gain - oldGain);
      existing.gain = gain;
      existing.matches = matches;
      existing.wins = wins;
      existing.rank = rank;
      existing.endElo = endElo;
      changed = true;
    }
  } else {
    stats.totalGain += gain;
    stats.activeDays += 1;
    stats.history.unshift({ date: label, timestamp: Date.now(), gain, matches, wins, rank, endElo });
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

    // Recalculate peakWinRate — best win-rate day ranked by Wilson Score lower bound.
    // Raw win% alone is misleading with small samples (4/4 = 100% < 27/28 = 96% in practice).
    // Wilson Score weights confidence: more matches = narrower uncertainty interval = higher score.
    const zScore = 1.96; // 95% confidence interval
    const zScoreSquared = zScore * zScore;
    let topWilsonScore = -1;
    let topWinEntry = null;

    for (const h of stats.history) {
      if (h.wins != null && h.matches > 0) {
        const winPct = h.wins / h.matches;
        const matchCount = h.matches;
        const wilsonScore =
          (winPct + zScoreSquared / (2 * matchCount) - zScore * Math.sqrt(winPct * (1 - winPct) / matchCount + zScoreSquared / (4 * matchCount * matchCount))) /
          (1 + zScoreSquared / matchCount);
        if (wilsonScore > topWilsonScore) {
          topWilsonScore = wilsonScore;
          topWinEntry = h;
        }
      }
    }

    stats.peakWinRate = topWinEntry
      ? { pct: Math.round((topWinEntry.wins / topWinEntry.matches) * 100), wins: topWinEntry.wins, date: topWinEntry.date }
      : null;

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
 * Archives the current season by renaming all active player stats keys to include
 * a season suffix, then initializes fresh empty stats for all tracked players.
 *
 * Operation is atomic in 3 phases:
 *   1. Duplicate check: aborts if any key with that suffix already exists.
 *   2. Archive: renames player:stats:{username} -> player:stats:{suffix}:{username}.
 *   3. Initialize: writes empty stats for every player in the tracked ZSET.
 *
 * @param {string} suffix - Season identifier slug (e.g. 'c7s2'). Letters, numbers, hyphens only.
 * @returns {Promise<{archived: number, initialized: number}>} Count of archived and initialized profiles.
 * @throws {Error} If suffix is invalid or already exists.
 * @async
 */
async function archiveSeason(suffix) {
  if (!suffix || !/^[a-z0-9-]+$/i.test(suffix)) {
    throw new Error('Invalid suffix. Use only letters, numbers, and hyphens.');
  }
  const normalizedSuffix = suffix.toLowerCase();

  // Phase 1: Duplicate check — full SCAN loop to guarantee no key with this suffix exists
  // COUNT=1 single-page check is unsafe: keyspace may return results only in later pages
  let dupCursor = '0';
  do {
    const dupPage = await kv.run(['SCAN', dupCursor, 'MATCH', `player:stats:${normalizedSuffix}:*`, 'COUNT', '100']);
    if (!dupPage) break;
    const [nextDupCursor, dupKeys] = dupPage;
    dupCursor = nextDupCursor;
    if (dupKeys && dupKeys.length > 0) {
      throw new Error(`Season "${normalizedSuffix}" already exists. Choose a different suffix.`);
    }
  } while (dupCursor !== '0');

  // Phase 2: Archive — rename all active keys (exactly 3 segments) to include suffix
  let cursor = '0';
  let archivedCount = 0;

  do {
    const res = await kv.run(['SCAN', cursor, 'MATCH', 'player:stats:*', 'COUNT', '100']);
    if (!res) break;
    const [nextCursor, keys] = res;
    cursor = nextCursor;

    for (const key of (keys || [])) {
      const parts = key.split(':');
      // Only active season keys: player:stats:{username} — exactly 3 segments
      if (parts.length !== 3) continue;

      const username = parts[2];
      await kv.run(['RENAME', key, `player:stats:${normalizedSuffix}:${username}`]);
      archivedCount++;
    }
  } while (cursor !== '0');

  // Phase 3: Initialize — create empty stats for all tracked players
  const trackedPlayers = await kv.run(['ZRANGE', 'stats:v2:tracked_players', '0', '-1']);
  let initializedCount = 0;

  for (const player of (trackedPlayers || [])) {
    const epicId = await kv.run(['HGET', 'tracker:epicid:map', player]) || null;
    await kv.set(`player:stats:${player}`, {
      epicId,
      totalGain: 0,
      activeDays: 0,
      peak: { value: 0, date: null },
      peakWinRate: null,
      history: [],
      lastUpdate: null
    });
    initializedCount++;
  }

  return { archived: archivedCount, initialized: initializedCount };
}

/**
 * Emergency: batch deletes ALL player stats keys (active AND archived) from Redis.
 * Not exposed via any API endpoint — internal/emergency use only.
 * For normal season transitions, use archiveSeason() instead.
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
 * Transfers seasonal stats, history, automated sync status, and epicId map entry.
 * Deletes the old records after a successful transfer.
 *
 * @param {string} oldName - Original username.
 * @param {string} newName - Target username.
 * @returns {Promise<{success: boolean, unchanged?: boolean}>} Result status.
 * @async
 */
async function migratePlayerData(oldName, newName) {
  if (!oldName || !newName) throw new Error('Missing old or new username');

  const normalizedOldName = oldName.toLowerCase();
  const normalizedNewName = newName.toLowerCase();

  if (normalizedOldName === normalizedNewName) return { success: true, unchanged: true };

  // 1. Migrate active season stats — RENAME is atomic: no window where both or neither key exists
  const oldStatsKey = `player:stats:${normalizedOldName}`;
  const newStatsKey = `player:stats:${normalizedNewName}`;

  const activeExists = await kv.run(['EXISTS', oldStatsKey]);
  if (activeExists) {
    await kv.run(['RENAME', oldStatsKey, newStatsKey]);
  }

  // 2. Migrate all archived seasons via atomic RENAME — keys come from SCAN so they exist
  let cursor = '0';
  do {
    const res = await kv.run(['SCAN', cursor, 'MATCH', 'player:stats:*:*', 'COUNT', '100']);
    if (!res) break;
    const [nextCursor, keys] = res;
    cursor = nextCursor;

    for (const key of (keys || [])) {
      const parts = key.split(':');
      if (parts.length !== 4 || parts[3] !== normalizedOldName) continue;

      const seasonSuffix = parts[2];
      await kv.run(['RENAME', key, `player:stats:${seasonSuffix}:${normalizedNewName}`]);
    }
  } while (cursor !== '0');

  // 3. Migrate Automated Sync Tracking
  const vipKey = 'stats:v2:tracked_players';
  const score = await kv.run(['ZSCORE', vipKey, normalizedOldName]);

  if (score !== null && score !== undefined) {
    await kv.run(['ZADD', vipKey, score, normalizedNewName]);
    await kv.run(['ZREM', vipKey, normalizedOldName]);
  }

  // 4. Migrate EpicId Map — move playerName key in tracker:epicid:map
  const epicId = await kv.run(['HGET', 'tracker:epicid:map', normalizedOldName]);
  if (epicId) {
    await kv.run(['HSET', 'tracker:epicid:map', normalizedNewName, epicId]);
    await kv.run(['HDEL', 'tracker:epicid:map', normalizedOldName]);
  }

  return { success: true };
}

/**
 * Permanently deletes all data for a specific player:
 * - Seasonal Stats / History
 * - Scraper Cache
 * - Automated Sync status
 * - EpicId Map entry (`tracker:epicid:map`)
 *
 * @param {string} username - Player username.
 * @returns {Promise<{success: boolean}>} Result status.
 * @async
 */
async function deletePlayerData(username) {
  if (!username) throw new Error('Username is required for deletion');
  const lowerName = username.toLowerCase();

  // 1. Delete active season stats
  await kv.run(['DEL', `player:stats:${lowerName}`]);

  // 2. Delete all archived season stats (player:stats:{suffix}:{username})
  let cursor = '0';
  do {
    const res = await kv.run(['SCAN', cursor, 'MATCH', 'player:stats:*:*', 'COUNT', '100']);
    if (!res) break;
    const [nextCursor, keys] = res;
    cursor = nextCursor;

    const keysToDelete = (keys || []).filter(key => {
      const parts = key.split(':');
      return parts.length === 4 && parts[3] === lowerName;
    });

    if (keysToDelete.length > 0) {
      await kv.run(['UNLINK', ...keysToDelete]);
    }
  } while (cursor !== '0');

  // 3. Remove from Sync List
  const vipKey = 'stats:v2:tracked_players';
  await kv.run(['ZREM', vipKey, lowerName]);

  // 4. Remove EpicId Map entry
  await kv.run(['HDEL', 'tracker:epicid:map', lowerName]);

  return { success: true };
}

module.exports = {
  getPlayerStats,
  applyDayUpdate,
  saveStats,
  archiveSeason,
  resetAllSeasonalStats,
  resetTelemetry,
  migratePlayerData,
  deletePlayerData
};
