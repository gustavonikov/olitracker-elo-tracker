const playerService = require('../services/playerService');
const scraper = require('../services/dataResolver');
const leaderboardService = require('../services/leaderboardService');
const statsService = require('../services/statsService');
const playerStatsService = require('../services/playerStatsService');

jest.mock('../services/dataResolver');
jest.mock('../services/leaderboardService');
jest.mock('../services/statsService');
jest.mock('../services/playerStatsService');

describe('PlayerService - Full Lifecycle Suite', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    playerService.__clearCache();

    // Default Mocks for Stats
    statsService.isPlayerTracked.mockResolvedValue(false);
    playerStatsService.getPlayerStats.mockResolvedValue({
      totalGain: 0,
      activeDays: 0,
      history: [],
      peak: { value: 0, date: null }
    });
  });

  test('getPlayerData should correctly orchestrate scraper and rank info', async () => {
    const mockData = {
      username: 'RealNikov',
      days: [{ rank: '#5 Elite', currentElo: 2500, entries: [] }],
      progression: [],
      url: 'https://olitracker.com/stats/RealNikov',
      _usedFallback: false
    };
    scraper.fetchPlayerData.mockResolvedValue(mockData);
    leaderboardService.getNextRankInfo.mockResolvedValue({ targetRank: '#4', eloNeeded: 100 });
    leaderboardService.getLeadRankInfo.mockResolvedValue({ targetRank: '#6', leadElo: 50 });

    const result = await playerService.getPlayerData('RealNikov');

    // Complete and redundant checks to ensure integrity
    expect(result.username).toBe('RealNikov');
    expect(result.nextRank.targetRank).toBe('#4');
    expect(result.leadRank.targetRank).toBe('#6');
    expect(scraper.fetchPlayerData).toHaveBeenCalledWith('RealNikov', expect.any(String));
  });

  test('getPlayerData should return cached data if second request is within TTL', async () => {
    scraper.fetchPlayerData.mockResolvedValue({ username: 'RealNikov', days: [{ currentElo: 2500, entries: [] }], progression: [], url: 'http://foo', _usedFallback: false });
    await playerService.getPlayerData('RealNikov');
    expect(scraper.fetchPlayerData).toHaveBeenCalledTimes(1);

    // Second case-insensitive call should come from cache
    await playerService.getPlayerData('realnikov');
    expect(scraper.fetchPlayerData).toHaveBeenCalledTimes(1);
  });

  test('getPlayerData should handle 404 errors from scraper gracefully', async () => {
    const error = new Error('Not Found');
    error.response = { status: 404 };
    scraper.fetchPlayerData.mockRejectedValue(error);
    await expect(playerService.getPlayerData('NonExistentUser')).rejects.toThrow();
  });

  test('getPlayerData should handle players with no ranked activity', async () => {
    // Cases where Oli Tracker returns "No recent activity"
    scraper.fetchPlayerData.mockResolvedValue({ username: 'AFK', days: [], message: 'No activity', _usedFallback: false });
    const result = await playerService.getPlayerData('AFK');
    expect(result.days).toHaveLength(0);
  });
});
