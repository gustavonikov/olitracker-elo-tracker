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

    expect(window.buildDayCard).toHaveBeenCalledTimes(2);
  });

  test('setResult should NOT inject extra today-card when backend returns Live Session fallback', () => {
    const mockData = {
      username: 'PlayerX',
      days: [{ label: 'Live Session', currentElo: 97563, rank: '#3 UNREAL', entries: [], totalMatches: 0, netChange: '+0', winRate: '0%' }]
    };

    UIController.setResult(mockData, 'lookup');

    expect(window.buildDayCard).toHaveBeenCalledTimes(1);
    expect(window.buildDayCard.mock.calls[0][0].label).toBe('Live Session');
  });

  test('setResult passes isOwner=true when session.playerName matches searched username', () => {
    global.StorageService.isOwner.mockReturnValue(true);
    const mockData = {
      username: 'PlayerX',
      days: [{ label: 'Today', currentElo: 1000, entries: [] }]
    };

    UIController.setResult(mockData, 'lookup');

    const firstCallContext = window.buildDayCard.mock.calls[0][1];
    expect(firstCallContext.isOwner).toBe(true);
  });

  test('setResult passes isOwner=false when session.playerName does not match', () => {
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

    expect(html).toContain('Leader');
    expect(html).toContain('🔥');
    expect(html).toContain('Grinder');
    expect(html).toContain('⚡');
    expect(html).toContain('var(--metal-gold-2)');
  });

  describe('rank-chip retry logic', () => {
    beforeEach(() => {
      jest.useFakeTimers();
      UIController._rankRetryTimer = null;
      global.window.fetchPlayerData = jest.fn().mockResolvedValue(null);
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    test('schedules retry when only nextRank is missing for rank between 2 and 99', () => {
      const mockData = {
        username: 'PlayerX',
        nextRank: null,
        leadRank: { targetRank: '#23', targetElo: 18000, leadElo: 1500 },
        days: [{ label: 'Today', currentElo: 19500, rank: '#22 Unreal', entries: [], totalMatches: 0, netChange: '+0', winRate: '0%' }]
      };

      UIController.setResult(mockData, 'lookup');

      expect(jest.getTimerCount()).toBeGreaterThan(0);
    });

    test('does not schedule retry when both nextRank and leadRank are present', () => {
      const mockData = {
        username: 'PlayerX',
        nextRank: { targetRank: '#21', targetElo: 20000, eloNeeded: 500 },
        leadRank: { targetRank: '#23', targetElo: 18000, leadElo: 1500 },
        days: [{ label: 'Today', currentElo: 19500, rank: '#22 Unreal', entries: [], totalMatches: 0, netChange: '+0', winRate: '0%' }]
      };

      UIController.setResult(mockData, 'lookup');

      expect(jest.getTimerCount()).toBe(0);
    });

    test('does not schedule retry when _rankRetried is true', () => {
      const mockData = {
        username: 'PlayerX',
        _rankRetried: true,
        nextRank: null,
        leadRank: null,
        days: [{ label: 'Today', currentElo: 19500, rank: '#22 Unreal', entries: [], totalMatches: 0, netChange: '+0', winRate: '0%' }]
      };

      UIController.setResult(mockData, 'lookup');

      expect(jest.getTimerCount()).toBe(0);
    });

    test('does not schedule retry for rank 1 where nextRank is legitimately absent', () => {
      const mockData = {
        username: 'PlayerX',
        nextRank: null,
        leadRank: { targetRank: '#2', targetElo: 55000, leadElo: 9261 },
        days: [{ label: 'Today', currentElo: 64261, rank: '#1 Unreal', entries: [], totalMatches: 0, netChange: '+0', winRate: '0%' }]
      };

      UIController.setResult(mockData, 'lookup');

      expect(jest.getTimerCount()).toBe(0);
    });
  });
});
