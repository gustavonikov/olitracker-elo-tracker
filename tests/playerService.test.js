const playerService = require('../services/playerService');
const scraper = require('../scraper');
const leaderboardService = require('../services/leaderboardService');

jest.mock('../scraper');
jest.mock('../services/leaderboardService');

describe('PlayerService - Full Lifecycle Suite', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    playerService.__clearCache();
  });

  test('getPlayerData should correctly orchestrate scraper and rank info', async () => {
    const mockData = { 
      username: 'RealNikov', 
      days: [{ rank: '#5 Elite', currentElo: 2500, entries: [] }], 
      progression: [], 
      url: 'https://olitracker.com/stats/RealNikov' 
    };
    scraper.scrapePlayerElo.mockResolvedValue(mockData);
    leaderboardService.getNextRankInfo.mockResolvedValue({ targetRank: '#4', eloNeeded: 100 });
    leaderboardService.getLeadRankInfo.mockResolvedValue({ targetRank: '#6', leadElo: 50 });

    const result = await playerService.getPlayerData('RealNikov');
    
    // Verificações completas e redundantes para garantir integridade
    expect(result.username).toBe('RealNikov');
    expect(result.nextRank.targetRank).toBe('#4');
    expect(result.leadRank.targetRank).toBe('#6');
    expect(scraper.scrapePlayerElo).toHaveBeenCalledWith('RealNikov');
  });

  test('getPlayerData should return cached data if second request is within TTL', async () => {
    scraper.scrapePlayerElo.mockResolvedValue({ username: 'RealNikov', days: [{ currentElo: 2500, entries: [] }], progression: [], url: 'http://foo' });
    await playerService.getPlayerData('RealNikov');
    expect(scraper.scrapePlayerElo).toHaveBeenCalledTimes(1);
    
    // Segunda chamada case-insensitive deve vir do cache
    await playerService.getPlayerData('realnikov');
    expect(scraper.scrapePlayerElo).toHaveBeenCalledTimes(1);
  });

  test('getPlayerData should handle 404 errors from scraper gracefully', async () => {
    const error = new Error('Not Found');
    error.response = { status: 404 };
    scraper.scrapePlayerElo.mockRejectedValue(error);
    await expect(playerService.getPlayerData('NonExistentUser')).rejects.toThrow();
  });

  test('getPlayerData should handle players with no ranked activity', async () => {
    // Casos em que o Oli Tracker retorna "No recent activity"
    scraper.scrapePlayerElo.mockResolvedValue({ username: 'AFK', days: [], message: 'No activity' });
    const result = await playerService.getPlayerData('AFK');
    expect(result.days).toHaveLength(0);
  });
});
