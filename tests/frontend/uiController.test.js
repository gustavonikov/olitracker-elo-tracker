/**
 * @jest-environment jsdom
 */

// Mock globals expected by the controller
global.escapeHtml = (str) => String(str);
global.window.buildDayCard = jest.fn(() => '<div>MOCK_CARD</div>');
global.window.renderChart = jest.fn();
global.window.renderCompareChart = jest.fn();

// StorageService mock: simulates a non-logged-in user by default
global.StorageService = {
  getCurrentUser: jest.fn(() => null),
  isAdmin: jest.fn(() => false),
  isOwner: jest.fn(() => false)
};

const UIController = require('../../public/js/controllers/uiController');

describe('UIController - Main Logic Suite', () => {

  beforeEach(() => {
    document.body.innerHTML = `
      <div id="result-area"></div>
      <div id="chart-section"></div>
      <div id="refresh-badge"></div>
    `;
    jest.clearAllMocks();
    // Reset all StorageService helpers to non-logged-in defaults
    global.StorageService.getCurrentUser.mockReturnValue(null);
    global.StorageService.isAdmin.mockReturnValue(false);
    global.StorageService.isOwner.mockReturnValue(false);
  });

  test('setLoading should inject skeleton HTML', () => {
    UIController.setLoading();
    expect(document.getElementById('result-area').innerHTML).toContain('skeleton-card');
  });

  test('setError should inject error card with custom message', () => {
    UIController.setError('API Offline');
    expect(document.getElementById('result-area').innerHTML).toContain('Sync Error');
    expect(document.getElementById('result-area').innerHTML).toContain('API Offline');
  });

  test('setResult should auto-insert TODAY if session is older', () => {
    const mockData = {
      username: 'PlayerX',
      days: [{ label: 'Older Date', currentElo: 1000, entries: [] }]
    };
    
    UIController.setResult(mockData, 'lookup');
    
    // window.buildDayCard should have been called TWICE (one for the dummy today date and one for the real data)
    expect(window.buildDayCard).toHaveBeenCalledTimes(2);
  });

  test('setResult passes isOwner=true when session.playerName matches searched username', () => {
    global.StorageService.isOwner.mockReturnValue(true);
    const mockData = {
      username: 'PlayerX',
      days: [{ label: 'Today', currentElo: 1000, entries: [] }]
    };

    UIController.setResult(mockData, 'lookup');

    // The first card (isFirst=true) should receive isOwner=true
    const firstCallContext = window.buildDayCard.mock.calls[0][1];
    expect(firstCallContext.isOwner).toBe(true);
  });

  test('setResult passes isOwner=false when session.playerName does not match', () => {
    // isAdmin and isOwner both return false (default) — no-match scenario
    const mockData = {
      username: 'PlayerX',
      days: [{ label: 'Today', currentElo: 1000, entries: [] }]
    };

    UIController.setResult(mockData, 'lookup');

    const firstCallContext = window.buildDayCard.mock.calls[0][1];
    expect(firstCallContext.isOwner).toBe(false);
  });

  test('setCompareResult should award Leader and Grinder medals correctly', () => {
    const players = [
      { username: 'Lider', netInt: 100, netRaw: '+100', matchCount: 5, rank: 'Elite', avgKills: '2' },
      { username: 'Grinder', netInt: 10, netRaw: '+10', matchCount: 50, rank: 'Gold', avgKills: '1' }
    ];

    UIController.setCompareResult(players);
    const html = document.getElementById('result-area').innerHTML;

    // Leader should have the Leader phrase (or the 🔥 icon)
    expect(html).toContain('Leader');
    expect(html).toContain('🔥');

    // Grinder should have the Grinder phrase (or the ⚡ icon)
    expect(html).toContain('Grinder');
    expect(html).toContain('⚡');
    
    // First place should have the Golden gradient
    expect(html).toContain('#d4af37'); // Gold color
  });
});
