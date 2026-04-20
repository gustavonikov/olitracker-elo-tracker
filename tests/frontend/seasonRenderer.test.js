/**
 * @jest-environment jsdom
 */

describe('SeasonRenderer', () => {
  const mockSeasonal = {
    history: [
      { date: 'January 01', gain: 100, matches: 5 },
      { date: 'January 02', gain: -50, matches: 2 },
      { date: 'February 10', gain: 200, matches: 10 }
    ],
    totalGain: 250,
    activeDays: 3,
    peak: { value: 300, date: 'February 10' }
  };

  beforeEach(() => {
    jest.resetModules();
    // mock global escapeHtml
    window.escapeHtml = (s) => s;
    require('../../public/js/renderers/seasonRenderer');
  });

  test('buildSeasonView shows no-data card when history is empty', () => {
    const html = window.SeasonRenderer.buildSeasonView({ history: [] }, 'Player1');
    expect(html).toContain('no-data-card');
    expect(html).toContain('Player1');
  });

  test('buildSeasonView renders correct stats and history groups', () => {
    const html = window.SeasonRenderer.buildSeasonView(mockSeasonal, 'Player1');

    // Average calculation: 250 / 3 = 83
    expect(html).toContain('+83');
    expect(html).toContain('FEB 10'); // Peak date (Now abbreviated to 3 chars)
    expect(html).toContain('JANUARY 2026'); // Month keys
    expect(html).toContain('FEBRUARY 2026');
  });

  test('_groupHistoryByMonth groups data correctly', () => {
    const groups = window.SeasonRenderer._groupHistoryByMonth(mockSeasonal.history, 83);

    const janKey = `JANUARY ${new Date().getFullYear()}`;
    expect(groups[janKey].days.length).toBe(2);
    expect(groups[janKey].totalGain).toBe(50);
  });

  // --- Boundary Coverage: seasonWinPct (weighted) ---
  test('buildSeasonView renders weighted AVG WIN % when wins data is present', () => {
    // Day A: 2W / 2M = 100%, Day B: 20W / 27M = ~74%
    // Weighted: 22W / 29M = ~75.8% → rounds to 76%
    // Unweighted (old): (100 + 74) / 2 = 87% — must NOT appear
    const seasonal = {
      history: [
        { date: 'April 01', gain: 500, matches: 2, wins: 2 },
        { date: 'April 02', gain: 100, matches: 27, wins: 20 }
      ],
      totalGain: 600,
      activeDays: 2,
      peak: { value: 600, date: 'April 01' }
    };
    const html = window.SeasonRenderer.buildSeasonView(seasonal, 'Player1');
    expect(html).toContain('76%');   // weighted result
    expect(html).not.toContain('87%'); // unweighted result must NOT appear
  });

  test('buildSeasonView shows no win rate when no days have wins data', () => {
    // No entry has a wins field — seasonWinPct must be null (no % rendered in header)
    const seasonal = {
      history: [
        { date: 'April 01', gain: 100, matches: 5 },
        { date: 'April 02', gain: 200, matches: 3 }
      ],
      totalGain: 300,
      activeDays: 2,
      peak: { value: 300, date: 'April 02' }
    };
    const html = window.SeasonRenderer.buildSeasonView(seasonal, 'Player1');
    expect(html).toContain('N/A'); // null branch renders N/A
  });

  test('_buildSuperChip assigns correct classes based on gain', () => {
    const chipGain = window.SeasonRenderer._buildSuperChip({ gain: 100, date: 'Jan 1', matches: 1 });
    const chipLoss = window.SeasonRenderer._buildSuperChip({ gain: -10, date: 'Jan 1', matches: 1 });
    const chipZero = window.SeasonRenderer._buildSuperChip({ gain: 0, date: 'Jan 1', matches: 1 });
    const chipHigh = window.SeasonRenderer._buildSuperChip({ gain: 600, date: 'Jan 1', matches: 1 });

    expect(chipGain).toContain('chip-gain');
    expect(chipLoss).toContain('chip-loss');
    expect(chipZero).toContain('chip-zero');
    expect(chipHigh).toContain('chip-high-gain');
  });
});
