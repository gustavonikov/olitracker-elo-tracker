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
