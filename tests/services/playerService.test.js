const playerService = require('../../services/playerService');
const scraper = require('../../services/dataResolver');
const leaderboardService = require('../../services/leaderboardService');
const statsService = require('../../services/statsService');
const playerStatsService = require('../../services/playerStatsService');
const securityService = require('../../services/securityService');

jest.mock('../../services/dataResolver');
jest.mock('../../services/leaderboardService');
jest.mock('../../services/statsService');
jest.mock('../../services/playerStatsService');
jest.mock('../../services/securityService');

describe('PlayerService - Full Lifecycle Suite', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    playerService.__clearCache();
    
    statsService.isPlayerTracked.mockResolvedValue(false);
    statsService.recordError.mockReturnValue(Promise.resolve({}));
    playerStatsService.getPlayerStats.mockResolvedValue({
      totalGain: 0, activeDays: 0, history: [], peak: { value: 0, date: null }
    });
    playerStatsService.applyDayUpdate.mockReturnValue(false);
    securityService.isLockdownActive.mockResolvedValue(false);
    leaderboardService.getNextRankInfo.mockResolvedValue({});
    leaderboardService.getLeadRankInfo.mockResolvedValue({});
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('getPlayerData should correctly orchestrate scraper and rank info', async () => {
    scraper.fetchPlayerData.mockResolvedValue({ username: 'RealNikov', days: [] });
    const result = await playerService.getPlayerData('RealNikov');
    expect(result.username).toBe('RealNikov');
  });

  test('concurrency lock: sharing promise for parallel requests', async () => {
    let resolveScraper;
    const scraperPromise = new Promise(resolve => { resolveScraper = resolve; });
    scraper.fetchPlayerData.mockReturnValue(scraperPromise);

    const p1 = playerService.getPlayerData('Nikov');
    const p2 = playerService.getPlayerData('Nikov');

    resolveScraper({ username: 'Nikov', days: [], _usedFallback: false });
    const [_r1, _r2] = await Promise.all([p1, p2]);

    expect(scraper.fetchPlayerData).toHaveBeenCalledTimes(1);
  });

  test('rate gate: waiting before subsequent overlay requests', async () => {
    jest.resetModules();
    jest.useFakeTimers();
    // Re-acquire fresh mocks after resetModules
    const ps = require('../../services/playerService');
    const sc = require('../../services/dataResolver');
    const ss = require('../../services/statsService');
    sc.fetchPlayerData.mockResolvedValue({ username: 'P1', days: [] });
    ss.isPlayerTracked.mockResolvedValue(false);

    // This call should be immediate because it's a fresh module
    await ps.getPlayerData('P1', 'overlay');
    
    // This call should trigger wait
    const p2Promise = ps.getPlayerData('P2', 'overlay');
    
    // Advance timers
    jest.advanceTimersByTime(30000);
    
    await p2Promise;
    expect(sc.fetchPlayerData).toHaveBeenCalledTimes(2);
  }, 10000);

  test('persistent stats sync: applying day updates during CRON source', async () => {
    statsService.isPlayerTracked.mockResolvedValue(true);
    playerStatsService.getPlayerStats.mockResolvedValue({ history: [] });
    playerStatsService.applyDayUpdate.mockReturnValue(true);
    scraper.fetchPlayerData.mockResolvedValue({ username: 'Pro', days: [{currentElo: 3000}] });

    await playerService.getPlayerData('Pro', 'cron');
    expect(playerStatsService.saveStats).toHaveBeenCalled();
  });

  test('error recording: calls statsService on scraper failure', async () => {
    const error = new Error('Scrape Fail');
    error.status = 502;
    scraper.fetchPlayerData.mockRejectedValue(error);

    await expect(playerService.getPlayerData('FailUser')).rejects.toThrow('Scrape Fail');
    expect(statsService.recordError).toHaveBeenCalled();
  });
});
