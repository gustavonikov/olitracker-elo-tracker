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

    expect(html).toContain('+83');
    expect(html).toContain('FEB 10');
    expect(html).toContain('JANUARY 2026');
    expect(html).toContain('FEBRUARY 2026');
  });

  test('_groupHistoryByMonth groups data correctly', () => {
    const groups = window.SeasonRenderer._groupHistoryByMonth(mockSeasonal.history);

    const janKey = `JANUARY ${new Date().getFullYear()}`;
    expect(groups[janKey].days.length).toBe(2);
    expect(groups[janKey].totalGain).toBe(50);
  });

  test('buildSeasonView derives totalGain from history, ignoring stale counter', () => {
    const seasonal = {
      history: [
        { date: 'April 01', gain: 100, matches: 3 },
        { date: 'April 02', gain: 200, matches: 5 }
      ],
      totalGain: 999,
      activeDays: 2,
      peak: { value: 200, date: 'April 02' }
    };
    const html = window.SeasonRenderer.buildSeasonView(seasonal, 'Player1');
    expect(html).toContain('+150');
    expect(html).not.toContain('+500');
  });

  test('_groupHistoryByMonth divides monthly avg only by active days, not all days', () => {
    const historyWithZeroDay = [
      { date: 'May 01', gain: 300, matches: 5 },
      { date: 'May 02', gain: 0,   matches: 0 },
      { date: 'May 03', gain: 100, matches: 2 }
    ];
    const groups = window.SeasonRenderer._groupHistoryByMonth(historyWithZeroDay);
    const mayKey = `MAY ${new Date().getFullYear()}`;

    expect(groups[mayKey].avg).toBe(200);
    expect(groups[mayKey].avg).not.toBe(133);
  });

  test('buildSeasonView renders PEAK WIN % card with correct value', () => {
    const seasonal = {
      history: [
        { date: 'April 01', gain: 500, matches: 2, wins: 2 },
        { date: 'April 02', gain: 100, matches: 27, wins: 20 }
      ],
      totalGain: 600,
      activeDays: 2,
      peak: { value: 600, date: 'April 01' },
      peakWinRate: { pct: 92, wins: 34, date: 'April 24' }
    };
    const html = window.SeasonRenderer.buildSeasonView(seasonal, 'Player1');
    expect(html).toContain('PEAK WIN %');
    expect(html).toContain('92%');
    expect(html).toContain('34W');
  });

  test('_groupHistoryByMonth: first month has perf null, second month calculates vs previous', () => {
    const history = [
      { date: 'April 01', gain: 100, matches: 2 },
      { date: 'April 02', gain: 300, matches: 4 },
      { date: 'May 01', gain: 300, matches: 3 },
      { date: 'May 02', gain: 300, matches: 3 }
    ];
    const year = new Date().getFullYear();
    const groups = window.SeasonRenderer._groupHistoryByMonth(history);

    expect(groups[`APRIL ${year}`].perf).toBeNull();
    expect(groups[`MAY ${year}`].perf).toBe(50);
  });

  test('_groupHistoryByMonth: perf stays null when previous month avg is zero', () => {
    const history = [
      { date: 'March 01', gain: 0, matches: 0 },
      { date: 'April 01', gain: 200, matches: 3 }
    ];
    const year = new Date().getFullYear();
    const groups = window.SeasonRenderer._groupHistoryByMonth(history);

    expect(groups[`MARCH ${year}`].perf).toBeNull();
    expect(groups[`APRIL ${year}`].perf).toBeNull();
  });

  test('buildSeasonView: PERF chip absent for first month, present for second', () => {
    const seasonal = {
      history: [
        { date: 'April 01', gain: 200, matches: 3 },
        { date: 'May 01', gain: 300, matches: 3 }
      ],
      peak: { value: 300, date: 'May 01' }
    };
    const html = window.SeasonRenderer.buildSeasonView(seasonal, 'Player1');

    const perfMatches = (html.match(/month-perf/g) || []).length;
    expect(perfMatches).toBe(1);

    const aprilStart = html.indexOf('APRIL');
    const mayStart = html.indexOf('MAY 20');
    const aprilSection = html.substring(aprilStart, mayStart > aprilStart ? mayStart : html.length);
    expect(aprilSection).not.toContain('month-perf');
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

  test('_buildSuperChip renders N/A matches tooltip when matches field is absent', () => {
    const chip = window.SeasonRenderer._buildSuperChip({ gain: 2720, date: 'April 25' });

    expect(chip).toContain('N/A matches');
    expect(chip).not.toContain('undefined');
  });
});
