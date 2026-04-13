/**
 * leaderboardService.test.js
 *
 * leaderboardService requires './dataResolver' (i.e., services/dataResolver).
 * We mock the dataResolver via its resolved path from the test directory: '../services/dataResolver'.
 *
 * The leaderboard also persists to disk between runs. We mock `fs.writeFileSync`
 * and `fs.existsSync` to prevent disk reads from loading stale data between tests,
 * ensuring each test starts from an empty cache filled only by its own mockResolvedValue.
 */

jest.mock('../services/dataResolver');
jest.mock('fs', () => ({
  ...jest.requireActual('fs'),
  writeFileSync: jest.fn(), // prevent disk writes
  existsSync:   jest.fn(() => false) // prevent disk reads (forces empty cache on load)
}));

const scraper = require('../services/dataResolver');
const leaderboardService = require('../services/leaderboardService');

describe('LeaderboardService - Full Suite', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('getNextRankInfo should return next rank details when player is behind', async () => {
    scraper.scrapeTopPlayers.mockResolvedValue([
      { rank: 1, name: 'P1', elo: 5000 },
      { rank: 2, name: 'P2', elo: 4800 },
      { rank: 3, name: 'P3', elo: 4600 }
    ]);

    await leaderboardService.refreshCache();
    const result = await leaderboardService.getNextRankInfo('#3 Elite', 4600);
    expect(result.targetRank).toBe('#2');
    expect(result.eloNeeded).toBe(200);
  });

  test('getLeadRankInfo should return defense details when player is ahead', async () => {
    scraper.scrapeTopPlayers.mockResolvedValue([
      { rank: 9, elo: 3000 },
      { rank: 10, elo: 2800 }
    ]);

    await leaderboardService.refreshCache();
    const result = await leaderboardService.getLeadRankInfo('#9 Champion', 3000);
    expect(result.targetRank).toBe('#10');
    expect(result.leadElo).toBe(200);
  });

  test('getNextRankInfo should return null if player is already rank #1', async () => {
    scraper.scrapeTopPlayers.mockResolvedValue([{ rank: 1, name: 'King', elo: 9999 }]);

    await leaderboardService.refreshCache();
    const result = await leaderboardService.getNextRankInfo('#1 Unreal', 9999);
    expect(result).toBeNull();
  });

  test('getNextRankInfo should clamp target to #100 for players outside top 100', async () => {
    // rank 100 => ELO = 5000 - 99 * 10 = 4010
    const mockTotal = Array.from({ length: 100 }, (_, i) => ({ rank: i + 1, elo: 5000 - i * 10 }));
    scraper.scrapeTopPlayers.mockResolvedValue(mockTotal);

    await leaderboardService.refreshCache();
    const result = await leaderboardService.getNextRankInfo(null, 3000);
    expect(result.targetRank).toBe('#100');
    expect(result.targetElo).toBe(4010);
  });

  test('getNextRankInfo should return null if target rank is missing from cache', async () => {
    // Only rank 50 exists. Player is AT #50 → wants #49 → not in cache → null.
    scraper.scrapeTopPlayers.mockResolvedValue([{ rank: 50, elo: 3000 }]);

    await leaderboardService.refreshCache();
    const result = await leaderboardService.getNextRankInfo('#50 Champion', 3000);
    expect(result).toBeNull();
  });
});
