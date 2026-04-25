const {
  applyDayUpdate,
  getPlayerStats,
  saveStats,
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
// SUITE 6: Wins & peakWinRate
// ─────────────────────────────────────────────────────────────
describe('applyDayUpdate — Wins & peakWinRate', () => {
  test('should persist wins and rank in history entry', () => {
    const stats = buildStats();
    applyDayUpdate(stats, buildDay('April 3', '+3501', '42', 16, '#4 Unreal'));
    expect(stats.history[0]).toMatchObject({ date: 'April 3', gain: 3501, matches: 42, wins: 16, rank: '#4 Unreal' });
  });

  test('should calculate peakWinRate for the day with highest win%', () => {
    const stats = buildStats();
    applyDayUpdate(stats, buildDay('April 2', '+1000', '10', 5, null)); // 50%
    applyDayUpdate(stats, buildDay('April 3', '+1500', '8', 7, null));  // 87.5%
    applyDayUpdate(stats, buildDay('April 4', '+800', '12', 6, null));  // 50%
    expect(stats.peakWinRate).toMatchObject({ pct: 88, wins: 7, date: 'April 3' });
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
    jest.clearAllMocks();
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

  test('migratePlayerData transfers stats and sync status', async () => {
    kv.get.mockResolvedValueOnce({ gain: 500 });
    kv.run
      .mockResolvedValueOnce('OK')      // DEL stats
      .mockResolvedValueOnce('1000')    // ZSCORE
      .mockResolvedValueOnce(1)         // ZADD
      .mockResolvedValueOnce(1);        // ZREM

    const res = await migratePlayerData('old', 'new');
    expect(res.success).toBe(true);
    expect(kv.set).toHaveBeenCalledWith('player:stats:new', { gain: 500 });
    expect(kv.run).toHaveBeenCalledWith(['ZADD', 'stats:v2:tracked_players', '1000', 'new']);
  });

  test('migratePlayerData skips sync if no score exists', async () => {
    kv.get.mockResolvedValueOnce(null);
    kv.run.mockResolvedValueOnce(null); // ZSCORE
    const res = await migratePlayerData('old', 'new');
    expect(res.success).toBe(true);
    expect(kv.run).not.toHaveBeenCalledWith(expect.arrayContaining(['ZADD']));
  });

  test('deletePlayerData removes stats and sync', async () => {
    await deletePlayerData('niko');
    expect(kv.run).toHaveBeenCalledWith(['DEL', 'player:stats:niko']);
    expect(kv.run).toHaveBeenCalledWith(['ZREM', 'stats:v2:tracked_players', 'niko']);
  });

  test('getPlayerStats should handle raw string result from KV', async () => {
    kv.get.mockResolvedValueOnce('{"totalGain": 123}');
    const stats = await getPlayerStats('niko');
    expect(stats.totalGain).toBe(123);
  });
});

// ─────────────────────────────────────────────────────────────
// SUITE 7: maxMatchKills & peakMatchKills
// ─────────────────────────────────────────────────────────────
describe('applyDayUpdate — maxMatchKills & peakMatchKills', () => {
  test('should persist maxMatchKills in the history entry when provided', () => {
    const stats = buildStats();
    const day = { ...buildDay('April 3', '+3501', '42'), maxMatchKills: 18 };
    applyDayUpdate(stats, day);
    expect(stats.history[0].maxMatchKills).toBe(18);
  });

  test('should store null maxMatchKills when field is absent', () => {
    const stats = buildStats();
    applyDayUpdate(stats, buildDay('April 3', '+3501', '42'));
    expect(stats.history[0].maxMatchKills).toBeNull();
  });

  test('should store null maxMatchKills when value is 0', () => {
    const stats = buildStats();
    const day = { ...buildDay('April 3', '+3501', '42'), maxMatchKills: 0 };
    applyDayUpdate(stats, day);
    expect(stats.history[0].maxMatchKills).toBeNull();
  });

  test('should set peakMatchKills to the day with highest maxMatchKills', () => {
    const stats = buildStats();
    applyDayUpdate(stats, { ...buildDay('April 2', '+1000', '10'), maxMatchKills: 8 });
    applyDayUpdate(stats, { ...buildDay('April 3', '+1500', '8'), maxMatchKills: 20 });
    applyDayUpdate(stats, { ...buildDay('April 4', '+800', '12'), maxMatchKills: 5 });
    expect(stats.peakMatchKills).toMatchObject({ kills: 20, date: 'April 3' });
  });

  test('should set peakMatchKills to null when no days have maxMatchKills', () => {
    const stats = buildStats();
    applyDayUpdate(stats, buildDay('April 3', '+3501', '42'));
    expect(stats.peakMatchKills).toBeNull();
  });

  test('should update peakMatchKills when an existing day gets a higher maxMatchKills', () => {
    const stats = buildStats({
      activeDays: 1,
      totalGain: 1000,
      peakMatchKills: { kills: 10, date: 'April 2' },
      history: [{ date: 'April 2', gain: 1000, matches: 10, maxMatchKills: 10 }]
    });
    const day = { ...buildDay('April 2', '+1000', '10'), maxMatchKills: 18 };
    applyDayUpdate(stats, day);
    expect(stats.peakMatchKills).toMatchObject({ kills: 18, date: 'April 2' });
  });
});
