const {
  applyDayUpdate,
  getPlayerStats,
  saveStats,
  archiveSeason,
  resetAllSeasonalStats,
  resetTelemetry,
  migratePlayerData,
  deletePlayerData
} = require('../../services/playerStatsService');
const kv = require('../../utils/kvStore');

jest.mock('../../utils/kvStore');
jest.mock('../../utils/logger', () => ({
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn()
}));
jest.mock('../../utils/logger', () => ({
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn()
}));

/**
 * Factory: builds a clean stats object (mirrors getPlayerStats default shape).
 */
function buildStats(overrides = {}) {
  return {
    epicId: null,
    totalGain: 0,
    activeDays: 0,
    peak: { value: 0, date: null },
    history: [],
    lastUpdate: null,
    ...overrides
  };
}

/**
 * Factory: builds a minimal day object that satisfies applyDayUpdate.
 */
function buildDay(label, netChange, totalMatches, wins, rank) {
  return { label, netChange: netChange.toString(), totalMatches: totalMatches.toString(), wins: wins ?? undefined, rank: rank ?? undefined };
}

// ─────────────────────────────────────────────────────────────
// SUITE 1: Guard Clauses
// ─────────────────────────────────────────────────────────────
describe('applyDayUpdate — Guard Clauses', () => {
  test('should return false and not mutate stats when label is missing', () => {
    const stats = buildStats();
    const result = applyDayUpdate(stats, { netChange: '+1000', totalMatches: '10' });
    expect(result).toBe(false);
    expect(stats.history).toHaveLength(0);
  });

  test('should return false when label is "Live Session"', () => {
    const stats = buildStats();
    const result = applyDayUpdate(stats, buildDay('Live Session', '+500', '5'));
    expect(result).toBe(false);
    expect(stats.history).toHaveLength(0);
  });

  test('should return false when label is "Today" (incomplete day guard)', () => {
    const stats = buildStats();
    const result = applyDayUpdate(stats, buildDay('Today', '+800', '8'));
    expect(result).toBe(false);
    expect(stats.history).toHaveLength(0);
  });

  test('should return false when totalMatches is 0', () => {
    const stats = buildStats();
    const result = applyDayUpdate(stats, buildDay('April 3', '+1000', '0'));
    expect(result).toBe(false);
    expect(stats.history).toHaveLength(0);
  });

  test('should return false and not write to history when netIsApiCorrupted is true', () => {
    const stats = buildStats();
    const corruptedDay = { ...buildDay('April 16', '+33983', '7'), netIsApiCorrupted: true };
    const result = applyDayUpdate(stats, corruptedDay);
    expect(result).toBe(false);
    expect(stats.history).toHaveLength(0);
    expect(stats.totalGain).toBe(0);
  });

  test('force=true bypasses netIsApiCorrupted guard — season day-1 (start: null) uses apiNetEnd as gain', () => {
    const stats = buildStats();
    const seasonDay1 = {
      ...buildDay('June 6', '+NaN', '77'),
      netIsApiCorrupted: true,
      apiNetStart: null,
      apiNetEnd: 3603,
    };
    const result = applyDayUpdate(stats, seasonDay1, true);
    expect(result).toBe(true);
    expect(stats.history).toHaveLength(1);
    expect(stats.history[0].gain).toBe(3603);
    expect(stats.totalGain).toBe(3603);
  });

  test('force=true bypasses netIsApiCorrupted guard — mid-season uses apiNetEnd - apiNetStart as gain', () => {
    const stats = buildStats();
    const midSeasonDay = {
      ...buildDay('June 5', '+NaN', '20'),
      netIsApiCorrupted: true,
      apiNetStart: 3000,
      apiNetEnd: 5000,
    };
    const result = applyDayUpdate(stats, midSeasonDay, true);
    expect(result).toBe(true);
    expect(stats.history[0].gain).toBe(2000);
    expect(stats.totalGain).toBe(2000);
  });
});

// ─────────────────────────────────────────────────────────────
// SUITE 2: New Day Insertion
// ─────────────────────────────────────────────────────────────
describe('applyDayUpdate — New Day Insertion', () => {
  test('should insert a new day and update totalGain and activeDays', () => {
    const stats = buildStats();
    const changed = applyDayUpdate(stats, buildDay('April 3', '+3501', '42'));

    expect(changed).toBe(true);
    expect(stats.totalGain).toBe(3501);
    expect(stats.activeDays).toBe(1);
    expect(stats.history).toHaveLength(1);
    expect(stats.history[0]).toMatchObject({ date: 'April 3', gain: 3501, matches: 42 });
  });

  test('should insert at the front of the history array (latest-first)', () => {
    const stats = buildStats();
    applyDayUpdate(stats, buildDay('April 2', '+1500', '15'));
    applyDayUpdate(stats, buildDay('April 3', '+3000', '30'));
    expect(stats.history[0].date).toBe('April 3');
    expect(stats.history[1].date).toBe('April 2');
  });

  test('should persist endElo from day.currentElo in the history entry', () => {
    const stats = buildStats();
    // Divergence: endElo=74460 is a real value from the API, not 0.
    // Only passes if applyDayUpdate reads day.currentElo and stores it as endElo.
    const day = { ...buildDay('April 3', '+2850', '39'), currentElo: 74460 };
    applyDayUpdate(stats, day);
    expect(stats.history[0].endElo).toBe(74460);
  });

  test('should store endElo as null when day.currentElo is missing', () => {
    const stats = buildStats();
    applyDayUpdate(stats, buildDay('April 3', '+2850', '39')); // no currentElo
    expect(stats.history[0].endElo).toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────
// SUITE 3: Existing Day Update
// ─────────────────────────────────────────────────────────────
describe('applyDayUpdate — Existing Day Update', () => {
  test('should update gain/matches and adjust totalGain delta for an existing day', () => {
    const stats = buildStats({ totalGain: 1000, activeDays: 1, history: [{ date: 'April 3', gain: 1000, matches: 10 }] });
    const changed = applyDayUpdate(stats, buildDay('April 3', '+3501', '42'));

    expect(changed).toBe(true);
    // totalGain should be adjusted by delta: 1000 + (3501 - 1000) = 3501
    expect(stats.totalGain).toBe(3501);
    expect(stats.history[0].gain).toBe(3501);
    expect(stats.history[0].matches).toBe(42);
    expect(stats.activeDays).toBe(1); // Not incremented for existing day
  });

  test('should return false (no change) if gain and matches are identical', () => {
    const stats = buildStats({ totalGain: 3501, activeDays: 1, history: [{ date: 'April 3', gain: 3501, matches: 42 }] });
    const changed = applyDayUpdate(stats, buildDay('April 3', '+3501', '42'));
    expect(changed).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────
// SUITE 4: Peak Recalculation (THE BUG FIX)
// ─────────────────────────────────────────────────────────────
describe('applyDayUpdate — Peak Recalculation', () => {
  test('should set peak to the highest day in history after insertion', () => {
    const stats = buildStats();
    applyDayUpdate(stats, buildDay('April 2', '+2247', '25'));
    applyDayUpdate(stats, buildDay('April 3', '+3501', '42'));

    expect(stats.peak.value).toBe(3501);
    expect(stats.peak.date).toBe('April 3');
  });

  test('BUG FIX: peak should NOT be higher than the max day chip — simulates intraday loss correction', () => {
    // Simulates a player that had a stale peak of +3605 from an intraday high,
    // but the day closed at +3501. After any subsequent update, peak must self-correct.
    const stats = buildStats({
      totalGain: 3501,
      activeDays: 1,
      peak: { value: 3605, date: 'April 3' }, // Old stale intraday peak
      history: [{ date: 'April 3', gain: 3501, matches: 42 }]
    });

    // Trigger a new day which will force a peak recalculation from history
    applyDayUpdate(stats, buildDay('April 4', '+2692', '30'));

    // Peak must now reflect the highest CHIP (April 3 @ 3501), NOT the stale 3605
    expect(stats.peak.value).toBe(3501);
    expect(stats.peak.date).toBe('April 3');
  });

  test('should correctly update peak when a new day surpasses all previous days', () => {
    const stats = buildStats({
      totalGain: 6000,
      activeDays: 2,
      peak: { value: 3501, date: 'April 3' },
      history: [
        { date: 'April 4', gain: 2500, matches: 30 },
        { date: 'April 3', gain: 3501, matches: 42 }
      ]
    });

    // New all-time record day
    applyDayUpdate(stats, buildDay('April 5', '+4000', '50'));

    expect(stats.peak.value).toBe(4000);
    expect(stats.peak.date).toBe('April 5');
  });

  test('should retain the existing peak if the new day does not surpass it', () => {
    const stats = buildStats({
      totalGain: 3501,
      activeDays: 1,
      peak: { value: 3501, date: 'April 3' },
      history: [{ date: 'April 3', gain: 3501, matches: 42 }]
    });

    applyDayUpdate(stats, buildDay('April 4', '+1000', '12'));

    expect(stats.peak.value).toBe(3501);
    expect(stats.peak.date).toBe('April 3');
  });
});

// ─────────────────────────────────────────────────────────────
// SUITE 5: Boundary & Edge Cases
// ─────────────────────────────────────────────────────────────
describe('applyDayUpdate — Boundary & Edge Cases', () => {
  test('should handle negative daily gain (loss day) correctly', () => {
    const stats = buildStats();
    const changed = applyDayUpdate(stats, buildDay('April 10', '-500', '8'));

    expect(changed).toBe(true);
    expect(stats.totalGain).toBe(-500);
    expect(stats.history[0].gain).toBe(-500);
  });

  test('should handle positive netChange string without "+" prefix', () => {
    const stats = buildStats();
    applyDayUpdate(stats, { label: 'April 5', netChange: '2000', totalMatches: '20' });
    expect(stats.history[0].gain).toBe(2000);
  });

  test('should update lastUpdate timestamp on change', () => {
    const stats = buildStats();
    const before = Date.now();
    applyDayUpdate(stats, buildDay('April 6', '+1500', '15'));
    expect(stats.lastUpdate).toBeGreaterThanOrEqual(before);
  });

  test('should NOT update lastUpdate if nothing changed', () => {
    const stats = buildStats({
      totalGain: 1500,
      activeDays: 1,
      history: [{ date: 'April 6', gain: 1500, matches: 15, wins: null, rank: null }],
      lastUpdate: 1000
    });
    applyDayUpdate(stats, buildDay('April 6', '+1500', '15'));
    expect(stats.lastUpdate).toBe(1000); // Unchanged
  });
});

// ─────────────────────────────────────────────────────────────
// SUITE 6: Wins & peakWinRate (Wilson Score)
// ─────────────────────────────────────────────────────────────
describe('applyDayUpdate — Wins & peakWinRate', () => {
  test('should persist wins and rank in history entry', () => {
    const stats = buildStats();
    applyDayUpdate(stats, buildDay('April 3', '+3501', '42', 16, '#4 Unreal'));
    expect(stats.history[0]).toMatchObject({ date: 'April 3', gain: 3501, matches: 42, wins: 16, rank: '#4 Unreal' });
  });

  test('should calculate peakWinRate for the day with highest Wilson Score', () => {
    const stats = buildStats();
    applyDayUpdate(stats, buildDay('April 2', '+1000', '10', 5, null));
    applyDayUpdate(stats, buildDay('April 3', '+1500', '8', 7, null));
    applyDayUpdate(stats, buildDay('April 4', '+800', '12', 6, null));
    expect(stats.peakWinRate).toMatchObject({ pct: 88, wins: 7, date: 'April 3' });
  });

  test('WILSON SCORE: should prefer 27/28 (96%) over 4/4 (100%) due to higher confidence', () => {
    const stats = buildStats();
    applyDayUpdate(stats, buildDay('April 1', '+500', '4', 4, null));
    applyDayUpdate(stats, buildDay('April 2', '+2232', '28', 27, null));
    expect(stats.peakWinRate).toMatchObject({ pct: 96, wins: 27, date: 'April 2' });
  });

  test('should set peakWinRate to null when no days have wins data', () => {
    const stats = buildStats();
    applyDayUpdate(stats, buildDay('April 3', '+3501', '42')); // wins: undefined
    expect(stats.peakWinRate).toBeNull();
  });

  test('should exclude days without wins from peakWinRate calculation', () => {
    const stats = buildStats();
    applyDayUpdate(stats, buildDay('April 2', '+1000', '10'));        // no wins
    applyDayUpdate(stats, buildDay('April 3', '+1500', '8', 4, null)); // 50%
    expect(stats.peakWinRate).toMatchObject({ pct: 50, wins: 4, date: 'April 3' });
  });
});

describe('playerStatsService — Backend Persistence', () => {
  beforeEach(() => {
    jest.resetAllMocks();
  });

  test('getPlayerStats returns default if missing', async () => {
    kv.get.mockResolvedValueOnce(null);
    const s = await getPlayerStats('niko');
    expect(s.totalGain).toBe(0);
  });

  test('saveStats calls kv.set', async () => {
    await saveStats('niko', { gain: 100 });
    expect(kv.set).toHaveBeenCalledWith('player:stats:niko', { gain: 100 });
  });

  test('resetAllSeasonalStats uses SCAN and UNLINK', async () => {
    kv.run
      .mockResolvedValueOnce(['next', ['k1', 'k2']]) // 1st SCAN
      .mockResolvedValueOnce('OK')                  // 1st UNLINK
      .mockResolvedValueOnce(['0', ['k3']])         // 2nd SCAN
      .mockResolvedValueOnce('OK');                 // 2nd UNLINK

    const count = await resetAllSeasonalStats();
    expect(count).toBe(3);
  });

  test('resetTelemetry deletes totals and scans others with keys', async () => {
    kv.run
      .mockResolvedValueOnce('OK')                  // DEL totals
      .mockResolvedValueOnce(['next', ['t1', 't2']]) // 1st SCAN
      .mockResolvedValueOnce('OK')                  // 1st UNLINK
      .mockResolvedValueOnce(['0', []]);            // 2nd SCAN (finish)
    await resetTelemetry();
    expect(kv.run).toHaveBeenCalledWith(['UNLINK', 't1', 't2']);
  });

  test('migratePlayerData renames active and archived season keys and migrates sync score', async () => {
    kv.run
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce('OK')
      .mockResolvedValueOnce(['next', ['player:stats:c7s2:old']])
      .mockResolvedValueOnce('OK')
      .mockResolvedValueOnce(['0', []])
      .mockResolvedValueOnce('1000')
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce('epic-abc-123')
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(1);

    const res = await migratePlayerData('old', 'new');
    expect(res.success).toBe(true);
    expect(kv.run).toHaveBeenCalledWith(['RENAME', 'player:stats:old', 'player:stats:new']);
    expect(kv.run).toHaveBeenCalledWith(['RENAME', 'player:stats:c7s2:old', 'player:stats:c7s2:new']);
    expect(kv.run).toHaveBeenCalledWith(['ZADD', 'stats:v2:tracked_players', '1000', 'new']);
    expect(kv.run).toHaveBeenCalledWith(['HGET', 'tracker:epicid:map', 'old']);
    expect(kv.run).toHaveBeenCalledWith(['HSET', 'tracker:epicid:map', 'new', 'epic-abc-123']);
    expect(kv.run).toHaveBeenCalledWith(['HDEL', 'tracker:epicid:map', 'old']);
  });

  test('migratePlayerData with no active key skips RENAME and skips sync registration when score is absent', async () => {
    kv.run
      .mockResolvedValueOnce(0)
      .mockResolvedValueOnce(['0', []])
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null);
    const res = await migratePlayerData('old', 'new');
    expect(res.success).toBe(true);
    expect(kv.run).not.toHaveBeenCalledWith(expect.arrayContaining(['RENAME']));
    expect(kv.run).not.toHaveBeenCalledWith(expect.arrayContaining(['ZADD']));
    expect(kv.run).not.toHaveBeenCalledWith(expect.arrayContaining(['HSET']));
    expect(kv.run).not.toHaveBeenCalledWith(expect.arrayContaining(['HDEL']));
  });

  test('migratePlayerData skips archived keys belonging to other players', async () => {
    kv.run
      .mockResolvedValueOnce(0)
      .mockResolvedValueOnce(['0', ['player:stats:c7s2:other', 'player:stats:c7s2:old']])
      .mockResolvedValueOnce('OK')
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null);

    await migratePlayerData('old', 'new');
    expect(kv.run).toHaveBeenCalledWith(['RENAME', 'player:stats:c7s2:old', 'player:stats:c7s2:new']);
    expect(kv.run).not.toHaveBeenCalledWith(['RENAME', 'player:stats:c7s2:other', expect.anything()]);
  });

  test('deletePlayerData removes active stats, all archived seasons, and sync', async () => {
    kv.run
      .mockResolvedValueOnce('OK')
      .mockResolvedValueOnce(['next', ['player:stats:c7s2:niko']])
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(['0', []])
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(1);

    await deletePlayerData('niko');
    expect(kv.run).toHaveBeenCalledWith(['DEL', 'player:stats:niko']);
    expect(kv.run).toHaveBeenCalledWith(['UNLINK', 'player:stats:c7s2:niko']);
    expect(kv.run).toHaveBeenCalledWith(['ZREM', 'stats:v2:tracked_players', 'niko']);
    expect(kv.run).toHaveBeenCalledWith(['HDEL', 'tracker:epicid:map', 'niko']);
  });

  test('getPlayerStats should handle raw string result from KV', async () => {
    kv.get.mockResolvedValueOnce('{"totalGain": 123}');
    const stats = await getPlayerStats('niko');
    expect(stats.totalGain).toBe(123);
  });
});

// ─────────────────────────────────────────────────────────────
// SUITE 8: archiveSeason
// ─────────────────────────────────────────────────────────────
describe('archiveSeason', () => {
  beforeEach(() => {
    jest.resetAllMocks();
  });

  test('throws on invalid suffix (special chars)', async () => {
    await expect(archiveSeason('c7 s2!')).rejects.toThrow('Invalid suffix');
  });

  test('throws when any archived key with that suffix already exists', async () => {
    kv.run.mockResolvedValueOnce(['0', ['player:stats:c7s2:emirrrsh']]);
    await expect(archiveSeason('c7s2')).rejects.toThrow('already exists');
  });

  test('renames only active season keys and skips already-archived keys', async () => {
    kv.run
      .mockResolvedValueOnce(['0', []])
      .mockResolvedValueOnce(['0', ['player:stats:emirrrsh', 'player:stats:c6s4:emirrrsh']])
      .mockResolvedValueOnce('OK')
      .mockResolvedValueOnce(['emirrrsh'])
      .mockResolvedValueOnce('abc123');

    const result = await archiveSeason('c7s2');
    expect(kv.run).toHaveBeenCalledWith(['RENAME', 'player:stats:emirrrsh', 'player:stats:c7s2:emirrrsh']);
    expect(kv.run).not.toHaveBeenCalledWith(['RENAME', 'player:stats:c6s4:emirrrsh', expect.anything()]);
    expect(result.archived).toBe(1);
  });

  test('initializes empty stats for every tracked player after archiving', async () => {
    kv.run
      .mockResolvedValueOnce(['0', []])
      .mockResolvedValueOnce(['0', []])
      .mockResolvedValueOnce(['emirrrsh', 'niko'])
      .mockResolvedValueOnce('epic-emirrrsh')
      .mockResolvedValueOnce('epic-niko');

    const result = await archiveSeason('c7s2');
    expect(kv.set).toHaveBeenCalledWith('player:stats:emirrrsh', expect.objectContaining({
      epicId: 'epic-emirrrsh',
      totalGain: 0,
      activeDays: 0,
      history: []
    }));
    expect(kv.set).toHaveBeenCalledWith('player:stats:niko', expect.objectContaining({
      epicId: 'epic-niko',
      totalGain: 0,
      activeDays: 0,
      history: []
    }));
    expect(result.initialized).toBe(2);
  });

  test('returns zero initialized when no tracked players are registered', async () => {
    kv.run
      .mockResolvedValueOnce(['0', []])
      .mockResolvedValueOnce(['0', []])
      .mockResolvedValueOnce([]);

    const result = await archiveSeason('c7s2');
    expect(result.initialized).toBe(0);
    expect(result.archived).toBe(0);
    expect(kv.set).not.toHaveBeenCalled();
  });

  test('returns correct archived and initialized counts', async () => {
    kv.run
      .mockResolvedValueOnce(['0', []])
      .mockResolvedValueOnce(['0', ['player:stats:emirrrsh']])
      .mockResolvedValueOnce('OK')
      .mockResolvedValueOnce(['emirrrsh'])
      .mockResolvedValueOnce('abc123');

    const result = await archiveSeason('c7s2');
    expect(result).toEqual({ archived: 1, initialized: 1 });
  });

  test('initializes with null epicId when player is absent from tracker:epicid:map', async () => {
    kv.run
      .mockResolvedValueOnce(['0', []])
      .mockResolvedValueOnce(['0', []])
      .mockResolvedValueOnce(['emirrrsh'])
      .mockResolvedValueOnce(null);

    await archiveSeason('c7s2');
    expect(kv.set).toHaveBeenCalledWith('player:stats:emirrrsh', expect.objectContaining({
      epicId: null,
      history: []
    }));
  });
});
