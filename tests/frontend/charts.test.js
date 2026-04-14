/**
 * @jest-environment jsdom
 */

describe('ChartService', () => {
  beforeEach(() => {
    jest.resetModules();
    document.body.innerHTML = `
      <div id="chart-section" style="display:none">
        <canvas id="elo-chart"></canvas>
      </div>
    `;
    // Mock Chart.js constructor
    global.Chart = jest.fn().mockImplementation(() => ({
      destroy: jest.fn(),
      update: jest.fn()
    }));
    
    // Mock getContext
    HTMLCanvasElement.prototype.getContext = jest.fn().mockReturnValue({
      createLinearGradient: jest.fn().mockReturnValue({
        addColorStop: jest.fn()
      })
    });

    // Mock CONFIG
    window.CONFIG = { CHART: { COLORS: ['#a855f7'], LEGEND_PADDING: 10, MARKER_SIZE: 10 } };

    require('../../public/js/charts');
  });

  test('renderLookupChart shows section and creates Chart when progression exists', () => {
    const progression = [
      { elo: 1000, matchCount: 0 },
      { elo: 1050, matchCount: 1 }
    ];

    window.ChartService.renderLookupChart(progression);

    expect(document.getElementById('chart-section').style.display).toBe('block');
    expect(global.Chart).toHaveBeenCalled();
  });

  test('renderLookupChart hides section if progression is too short', () => {
    window.ChartService.renderLookupChart([{ elo: 1000 }]);
    expect(document.getElementById('chart-section').style.display).toBe('none');
  });

  test('renderCompareChart creates chart with multiple datasets', () => {
    const players = [
      { username: 'P1', todayProg: [{ x: 1, y: 10 }] },
      { username: 'P2', todayProg: [{ x: 1, y: 20 }] }
    ];

    window.ChartService.renderCompareChart(players);

    expect(global.Chart).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      data: expect.objectContaining({
        datasets: expect.arrayContaining([
          expect.objectContaining({ label: '  P1' }),
          expect.objectContaining({ label: '  P2' })
        ])
      })
    }));
  });
});
