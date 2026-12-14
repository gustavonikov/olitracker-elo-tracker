/**
 * leaderboardService.test.js
 */

jest.mock('../../services/dataResolver');
jest.mock('fs', () => ({
  ...jest.requireActual('fs'),
  writeFileSync: jest.fn(),
  readFileSync: jest.fn(),
  existsSync: jest.fn(() => false)
}));
jest.mock('../../utils/kvStore');
jest.mock('../../services/statsService', () => ({
  recordError: jest.fn().mockResolvedValue({})
}));
jest.mock('../../services/securityService');

let scraper;
let kvStore;
let fs;
let _statsService;
let leaderboardService;
let securityService;

describe('LeaderboardService - Full Suite', () => {
  const now = 1713000000000;

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    jest.useFakeTimers();
    jest.setSystemTime(now);

    scraper = require('../../services/dataResolver');
    kvStore = require('../../utils/kvStore');
    fs = require('fs');
    _statsService = require('../../services/statsService');
    leaderboardService = require('../../services/leaderboardService');
    securityService = require('../../services/securityService');

    kvStore.isConfigured.mockReturnValue(false);
    kvStore.get.mockResolvedValue(null);
    kvStore.set.mockResolvedValue('OK');
    scraper.scrapeTopPlayers.mockResolvedValue([]);
    securityService.isLockdownActive.mockResolvedValue(false);
    securityService.getLockdownRemaining.mockReturnValue(0);
  });

  afterEach(() => {
    jest.useRealTimers();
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

  test('getLeadRankInfo returns data for rank 100 (top-500 boundary — previously null at top-100)', async () => {
    scraper.scrapeTopPlayers.mockResolvedValue([
      { rank: 100, elo: 5000 },
      { rank: 101, elo: 4800 }
    ]);

    await leaderboardService.refreshCache();
    const result = await leaderboardService.getLeadRankInfo('#100 Unreal', 5000);
    expect(result).not.toBeNull();
    expect(result.targetRank).toBe('#101');
    expect(result.leadElo).toBe(200);
  });

  test('getLeadRankInfo returns null when rank is 500 (at the top-500 boundary)', async () => {
    scraper.scrapeTopPlayers.mockResolvedValue([
      { rank: 500, elo: 1000 },
      { rank: 501, elo: 900 }
    ]);

    await leaderboardService.refreshCache();
    const result = await leaderboardService.getLeadRankInfo('#500 Unreal', 1000);
    expect(result).toBeNull();
  });

  describe('Storage & Initialization', () => {
    test('refreshCache saves to KV if configured', async () => {
      kvStore.isConfigured.mockReturnValue(true);
      scraper.scrapeTopPlayers.mockResolvedValue([{ rank: 1, elo: 1000 }]);

      await leaderboardService.refreshCache();
      expect(kvStore.set).toHaveBeenCalled();
    });

    test('initialize loads from KV if possible', async () => {
      kvStore.isConfigured.mockReturnValue(true);
      kvStore.get.mockResolvedValue({ data: [{ rank: 1, elo: 500 }], timestamp: now });

      await leaderboardService.initialize();
      const info = await leaderboardService.getLeaderboardSuggestions();
      expect(info).toHaveLength(1);
    });

    test('refreshCache joins existing refresh if already in progress', async () => {
      let resolveScraper;
      const p = new Promise(resolve => { resolveScraper = resolve; });
      scraper.scrapeTopPlayers.mockReturnValue(p);

      const r1 = leaderboardService.refreshCache('first');
      const r2 = leaderboardService.refreshCache('second');

      expect(r1).toBe(r2);

      resolveScraper([{ rank: 1, elo: 1000 }]);
      await r1;
      expect(scraper.scrapeTopPlayers).toHaveBeenCalledTimes(1);
    });

    test('Lazy initialization: getLeaderboardSuggestions triggers initialization if not called', async () => {
      kvStore.isConfigured.mockReturnValue(true);
      kvStore.get.mockResolvedValue({ data: [{ rank: 1, elo: 500 }], timestamp: now });

      const info = await leaderboardService.getLeaderboardSuggestions();

      expect(kvStore.get).toHaveBeenCalledWith('leaderboard', 1);
      expect(info).toHaveLength(1);
    });

    test('Lazy initialization: Concurrent requests join the same load promise', async () => {
      kvStore.isConfigured.mockReturnValue(true);

      let resolveKv;
      const kvPromise = new Promise(resolve => { resolveKv = resolve; });
      kvStore.get.mockReturnValue(kvPromise);

      const p1 = leaderboardService.getLeaderboardSuggestions();
      const p2 = leaderboardService.getNextRankInfo('#10', 1000);

      resolveKv({ data: [{ rank: 1, elo: 5000 }], timestamp: now });

      await Promise.all([p1, p2]);

      expect(kvStore.get).toHaveBeenCalledTimes(1);
    });

    test('initialize returns the same in-flight promise when called concurrently', async () => {
      kvStore.isConfigured.mockReturnValue(true);

      let resolveKv;
      kvStore.get.mockReturnValue(new Promise(resolve => { resolveKv = resolve; }));

      const p1 = leaderboardService.initialize();
      const p2 = leaderboardService.initialize();

      expect(p2).toBe(p1);

      resolveKv({ data: [{ rank: 1, elo: 5000 }], timestamp: now });
      await Promise.all([p1, p2]);

      expect(kvStore.get).toHaveBeenCalledTimes(1);
    });
  });

  describe('Storage Failure Resilience', () => {
    test('saveCacheToFile handles KV errors gracefully', async () => {
      kvStore.isConfigured.mockReturnValue(true);
      kvStore.set.mockRejectedValue(new Error('KV Fail'));
      scraper.scrapeTopPlayers.mockResolvedValue([{ rank: 1, elo: 1000 }]);

      await expect(leaderboardService.refreshCache()).resolves.not.toThrow();
    });

    test('loadCacheFromFile handles corrupt local disk data', async () => {
      kvStore.isConfigured.mockReturnValue(false);
      fs.existsSync.mockReturnValue(true);
      fs.readFileSync.mockReturnValue('not json');

      await expect(leaderboardService.initialize()).resolves.not.toThrow();
    });
  });

  describe('Ranking Logic Edge Cases - Precision', () => {
    test('getNextRankInfo triggers boot refresh when cache is extremely old', async () => {
      scraper.scrapeTopPlayers.mockResolvedValue([{ rank: 1, elo: 5000 }]);
      await leaderboardService.refreshCache();
      jest.setSystemTime(now + 86400000);

      await leaderboardService.getNextRankInfo('#50', 3000);

      await Promise.resolve();
      await Promise.resolve();
      expect(scraper.scrapeTopPlayers).toHaveBeenCalledTimes(2);
    });

    test('getLeadRankInfo triggers boot refresh when cache is extremely old', async () => {
      scraper.scrapeTopPlayers.mockResolvedValue([{ rank: 1, elo: 5000 }]);
      await leaderboardService.refreshCache();
      jest.setSystemTime(now + 86400000);

      await leaderboardService.getLeadRankInfo('#10', 4000);

      await Promise.resolve();
      await Promise.resolve();
      expect(scraper.scrapeTopPlayers).toHaveBeenCalledTimes(2);
    });

    test('getNextRankInfo does not trigger refresh when cache is moderately stale', async () => {
      scraper.scrapeTopPlayers.mockResolvedValue([{ rank: 1, elo: 5000 }]);
      await leaderboardService.refreshCache();
      jest.clearAllMocks();
      jest.setSystemTime(now + 60 * 60 * 1000);

      await leaderboardService.getNextRankInfo('#50', 3000);
      await Promise.resolve();

      expect(scraper.scrapeTopPlayers).not.toHaveBeenCalled();
    });

    test('getLeadRankInfo does not trigger refresh when cache is moderately stale', async () => {
      scraper.scrapeTopPlayers.mockResolvedValue([{ rank: 1, elo: 5000 }]);
      await leaderboardService.refreshCache();
      jest.clearAllMocks();
      jest.setSystemTime(now + 60 * 60 * 1000);

      await leaderboardService.getLeadRankInfo('#10', 4000);
      await Promise.resolve();

      expect(scraper.scrapeTopPlayers).not.toHaveBeenCalled();
    });

    test('getNextRankInfo returns null if leaderboard is empty', async () => {
      expect(await leaderboardService.getNextRankInfo('#10', 1000)).toBeNull();
    });

    test('getNextRankInfo returns null when playerElo is 0 (Oli API cold-profile bug)', async () => {
      scraper.scrapeTopPlayers.mockResolvedValue([
        { rank: 3, name: 'Opponent', elo: 75160 },
        { rank: 4, name: 'Player', elo: 74948 }
      ]);
      await leaderboardService.refreshCache();

      const result = await leaderboardService.getNextRankInfo('#4 Unreal', 0);

      expect(result).toBeNull();
    });

    test('getNextRankInfo returns correct eloNeeded when playerElo is valid', async () => {
      scraper.scrapeTopPlayers.mockResolvedValue([
        { rank: 3, name: 'Opponent', elo: 75160 },
        { rank: 4, name: 'Player', elo: 74948 }
      ]);
      await leaderboardService.refreshCache();

      const result = await leaderboardService.getNextRankInfo('#4 Unreal', 74948);

      expect(result).not.toBeNull();
      expect(result.eloNeeded).toBe(212);
      expect(result.targetElo).toBe(75160);
      expect(result.targetRank).toBe('#3');
    });

    test('getNextRankInfo returns eloNeeded 1 when tied in ELO with the rank above', async () => {
      scraper.scrapeTopPlayers.mockResolvedValue([
        { rank: 246, name: 'Flobba', elo: 3225 },
        { rank: 247, name: 'Froztiny', elo: 3225 }
      ]);
      await leaderboardService.refreshCache();

      const result = await leaderboardService.getNextRankInfo('#247 Unreal', 3225);

      expect(result).toEqual({
        targetRank: '#246',
        targetElo: 3225,
        eloNeeded: 1
      });
    });

    test('getNextRankInfo returns null when targetElo is strictly below playerElo', async () => {
      scraper.scrapeTopPlayers.mockResolvedValue([
        { rank: 246, name: 'Other', elo: 3224 },
        { rank: 247, name: 'Froztiny', elo: 3225 }
      ]);
      await leaderboardService.refreshCache();

      const result = await leaderboardService.getNextRankInfo('#247 Unreal', 3225);

      expect(result).toBeNull();
    });

    test('getLeadRankInfo returns null if leaderboard is empty', async () => {
      expect(await leaderboardService.getLeadRankInfo('#10', 1000)).toBeNull();
    });

    test('getLeadRankInfo returns null when playerElo is 0 (prevents negative leadElo from 0 - targetElo)', async () => {
      scraper.scrapeTopPlayers.mockResolvedValue([
        { rank: 4, name: 'GH TynnKz', elo: 74956 },
        { rank: 5, name: 'Other', elo: 63406 }
      ]);
      await leaderboardService.refreshCache();

      const result = await leaderboardService.getLeadRankInfo('#4 Unreal', 0);

      expect(result).toBeNull();
    });

    test('getNextRankInfo handles missing rank regex match — targets rank 500 (top-500 boundary)', async () => {
      scraper.scrapeTopPlayers.mockResolvedValue([{ rank: 500, elo: 5000 }]);
      await leaderboardService.refreshCache();
      const res = await leaderboardService.getNextRankInfo('INVALID', 1000);
      expect(res.targetRank).toBe('#500');
    });

    test('getNextRankInfo falls back to max cached rank (#100) for unranked player when cache is truncated', async () => {
      scraper.scrapeTopPlayers.mockResolvedValue([
        { rank: 1, name: 'Leader', elo: 1552 },
        { rank: 100, name: 'Cutoff', elo: 1373 }
      ]);
      await leaderboardService.refreshCache();

      const res = await leaderboardService.getNextRankInfo('Gold II', 1142);

      expect(res).toEqual({
        targetRank: '#100',
        targetElo: 1373,
        eloNeeded: 231
      });
    });

    test('getNextRankInfo clamps ranked player outside truncated cache to max cached rank (#100)', async () => {
      scraper.scrapeTopPlayers.mockResolvedValue([
        { rank: 1, name: 'Leader', elo: 1552 },
        { rank: 100, name: 'Cutoff', elo: 1373 }
      ]);
      await leaderboardService.refreshCache();

      const res = await leaderboardService.getNextRankInfo('#250 Unreal', 1200);

      expect(res).toEqual({
        targetRank: '#100',
        targetElo: 1373,
        eloNeeded: 173
      });
    });

    test('loadCacheFromFile handles valid disk data', async () => {
      kvStore.isConfigured.mockReturnValue(false);
      fs.existsSync.mockReturnValue(true);
      fs.readFileSync.mockReturnValue(JSON.stringify({ data: [{ rank: 1, elo: 100 }], timestamp: now }));

      await leaderboardService.initialize();
      expect(await leaderboardService.getLeaderboardSuggestions()).toHaveLength(1);
    });
  });

  describe('Lockdown Guard', () => {
    test('refreshCache skips scraping silently when lockdown is active', async () => {
      securityService.isLockdownActive.mockResolvedValue(true);
      securityService.getLockdownRemaining.mockReturnValue(1200000);

      await leaderboardService.refreshCache('cron');

      expect(scraper.scrapeTopPlayers).not.toHaveBeenCalled();
    });

    test('refreshCache proceeds normally when lockdown is inactive', async () => {
      securityService.isLockdownActive.mockResolvedValue(false);
      scraper.scrapeTopPlayers.mockResolvedValue([{ rank: 1, name: 'P1', elo: 5000 }]);

      await leaderboardService.refreshCache('cron');

      expect(scraper.scrapeTopPlayers).toHaveBeenCalledTimes(1);
    });
  });

  describe('Boot Refresh Error Isolation', () => {
    test('getNextRankInfo does not propagate boot refresh failure to caller', async () => {
      scraper.scrapeTopPlayers.mockResolvedValueOnce([{ rank: 1, elo: 5000 }]);
      await leaderboardService.refreshCache();
      jest.setSystemTime(now + 86400000);

      scraper.scrapeTopPlayers.mockRejectedValue(new Error('Cloudflare block'));

      await expect(leaderboardService.getNextRankInfo('#50', 3000)).resolves.not.toThrow();
      await Promise.resolve();
      await Promise.resolve();
    });

    test('getLeadRankInfo does not propagate boot refresh failure to caller', async () => {
      scraper.scrapeTopPlayers.mockResolvedValueOnce([{ rank: 1, elo: 5000 }]);
      await leaderboardService.refreshCache();
      jest.setSystemTime(now + 86400000);

      scraper.scrapeTopPlayers.mockRejectedValue(new Error('Session closed'));

      await expect(leaderboardService.getLeadRankInfo('#10', 4000)).resolves.not.toThrow();
      await Promise.resolve();
      await Promise.resolve();
    });
  });

  describe('getEloByRank', () => {
    test('returns ELO when rank is present in the in-memory cache', async () => {
      scraper.scrapeTopPlayers.mockResolvedValue([
        { rank: 4, name: 'TynnKz', elo: 74107 },
        { rank: 5, name: 'Other', elo: 72000 }
      ]);
      await leaderboardService.refreshCache();

      expect(await leaderboardService.getEloByRank('#4 Unreal')).toBe(74107);
    });

    test('returns null when rank is not in the cache (player outside top 100)', async () => {
      scraper.scrapeTopPlayers.mockResolvedValue([{ rank: 1, name: 'P1', elo: 90000 }]);
      await leaderboardService.refreshCache();

      expect(await leaderboardService.getEloByRank('#50 Unreal')).toBeNull();
    });

    test('returns null when rankStr is null or does not contain a rank number', async () => {
      expect(await leaderboardService.getEloByRank(null)).toBeNull();
      expect(await leaderboardService.getEloByRank('Elite')).toBeNull();
      expect(await leaderboardService.getEloByRank('')).toBeNull();
    });

    test('returns null on cold start when cache has not been populated yet', async () => {
      expect(await leaderboardService.getEloByRank('#4 Unreal')).toBeNull();
    });

    test('awaits _loadPromise guard when initialize() is in progress (cold-start race condition)', async () => {
      kvStore.isConfigured.mockReturnValue(true);
      kvStore.get.mockResolvedValue(JSON.stringify({
        data: [{ rank: 4, name: 'TynnKz', elo: 74210 }],
        timestamp: Date.now()
      }));

      const initPromise = leaderboardService.initialize();
      const eloPromise = leaderboardService.getEloByRank('#4 Unreal');
      const [, elo] = await Promise.all([initPromise, eloPromise]);

      expect(elo).toBe(74210);
    });

    test('triggers lazy init and returns ELO when called before any other leaderboard method (!_initialized path)', async () => {
      kvStore.isConfigured.mockReturnValue(true);
      kvStore.get.mockResolvedValue(JSON.stringify({
        data: [{ rank: 4, name: 'TynnKz', elo: 74210 }],
        timestamp: Date.now()
      }));

      const elo = await leaderboardService.getEloByRank('#4 Unreal');

      expect(elo).toBe(74210);
    });
  });

  describe('getRankByName', () => {
    test('returns rank string when player is found by exact name', async () => {
      scraper.scrapeTopPlayers.mockResolvedValue([
        { rank: 8, name: 'nazctrl', elo: 30652 },
        { rank: 9, name: 'Other', elo: 28000 }
      ]);
      await leaderboardService.refreshCache();

      expect(await leaderboardService.getRankByName('nazctrl')).toBe('#8 Unreal');
    });

    test('returns rank string when name casing differs (case-insensitive match)', async () => {
      scraper.scrapeTopPlayers.mockResolvedValue([
        { rank: 3, name: 'Twitch Perkcules', elo: 45000 }
      ]);
      await leaderboardService.refreshCache();

      expect(await leaderboardService.getRankByName('twitch perkcules')).toBe('#3 Unreal');
      expect(await leaderboardService.getRankByName('TWITCH PERKCULES')).toBe('#3 Unreal');
    });

    test('returns null when player is not in the top-100 cache', async () => {
      scraper.scrapeTopPlayers.mockResolvedValue([
        { rank: 1, name: 'TopPlayer', elo: 90000 }
      ]);
      await leaderboardService.refreshCache();

      expect(await leaderboardService.getRankByName('unknownplayer')).toBeNull();
    });

    test('returns null when playerName is null or empty', async () => {
      expect(await leaderboardService.getRankByName(null)).toBeNull();
      expect(await leaderboardService.getRankByName('')).toBeNull();
    });

    test('returns null on cold start when cache has not been populated yet', async () => {
      expect(await leaderboardService.getRankByName('nazctrl')).toBeNull();
    });

    test('triggers lazy init and returns rank when called before any other leaderboard method', async () => {
      kvStore.isConfigured.mockReturnValue(true);
      kvStore.get.mockResolvedValue(JSON.stringify({
        data: [{ rank: 8, name: 'nazctrl', elo: 30652 }],
        timestamp: Date.now()
      }));

      const rank = await leaderboardService.getRankByName('nazctrl');

      expect(rank).toBe('#8 Unreal');
    });
  });

  describe('forMode() — per-mode isolation (Reload)', () => {
    test('BR legacy exports use the default "leaderboard" KV key and scrape with mode "br"', async () => {
      kvStore.isConfigured.mockReturnValue(true);
      scraper.scrapeTopPlayers.mockResolvedValue([{ rank: 1, name: 'P1', elo: 5000 }]);

      await leaderboardService.refreshCache('cron');

      expect(scraper.scrapeTopPlayers).toHaveBeenCalledWith('cron', 'br');
      expect(kvStore.set).toHaveBeenCalledWith('leaderboard', expect.objectContaining({ data: expect.any(Array) }));
    });

    test('forMode("reload") scrapes with mode "reload" and persists to "leaderboard:reload"', async () => {
      kvStore.isConfigured.mockReturnValue(true);
      scraper.scrapeTopPlayers.mockResolvedValue([{ rank: 1, name: 'Jxm 7', elo: 68979 }]);

      await leaderboardService.forMode('reload').refreshCache('cron');

      expect(scraper.scrapeTopPlayers).toHaveBeenCalledWith('cron', 'reload');
      expect(kvStore.set).toHaveBeenCalledWith('leaderboard:reload', expect.objectContaining({ data: [{ rank: 1, name: 'Jxm 7', elo: 68979 }] }));
      expect(kvStore.set).not.toHaveBeenCalledWith('leaderboard', expect.anything());
    });

    test('forMode("reload") lazy-loads from its own KV key', async () => {
      kvStore.isConfigured.mockReturnValue(true);
      kvStore.get.mockResolvedValue({ data: [{ rank: 3, name: 'jake 0505', elo: 64747 }], timestamp: now });

      const rank = await leaderboardService.forMode('reload').getRankByName('JAKE 0505');

      expect(kvStore.get).toHaveBeenCalledWith('leaderboard:reload', 1);
      expect(rank).toBe('#3 Unreal');
    });

    test('BR and Reload caches do not cross-contaminate', async () => {
      scraper.scrapeTopPlayers.mockImplementation(async (_source, mode) => (
        mode === 'reload'
          ? [{ rank: 3, name: 'ReloadGuy', elo: 64747 }]
          : [{ rank: 3, name: 'BrGuy', elo: 74948 }]
      ));

      await leaderboardService.refreshCache('cron');
      await leaderboardService.forMode('reload').refreshCache('cron');

      expect(await leaderboardService.getEloByRank('#3 Unreal')).toBe(74948);
      expect(await leaderboardService.forMode('reload').getEloByRank('#3 Unreal')).toBe(64747);
      expect(await leaderboardService.getRankByName('ReloadGuy')).toBeNull();
      expect(await leaderboardService.forMode('reload').getRankByName('BrGuy')).toBeNull();
    });

    test('each mode has its own refresh lock (BR refresh does not block Reload refresh)', async () => {
      let resolveBr;
      scraper.scrapeTopPlayers.mockImplementation((_source, mode) => (
        mode === 'br'
          ? new Promise(resolve => { resolveBr = resolve; })
          : Promise.resolve([{ rank: 1, name: 'R', elo: 1 }])
      ));

      const brRefresh = leaderboardService.refreshCache('cron');
      await leaderboardService.forMode('reload').refreshCache('cron');

      expect(scraper.scrapeTopPlayers).toHaveBeenCalledTimes(2);
      resolveBr([{ rank: 1, name: 'B', elo: 1 }]);
      await brRefresh;
    });

    test('forMode returns the same instance per mode and falls back to br for unknown modes', () => {
      expect(leaderboardService.forMode('reload')).toBe(leaderboardService.forMode('reload'));
      expect(leaderboardService.forMode('reload')).not.toBe(leaderboardService.forMode('br'));
      expect(leaderboardService.forMode('nope')).toBe(leaderboardService.forMode('br'));
      expect(leaderboardService.forMode()).toBe(leaderboardService.forMode('br'));
    });

    test('Reload instance persists to its own local file when KV is not configured', async () => {
      kvStore.isConfigured.mockReturnValue(false);
      scraper.scrapeTopPlayers.mockResolvedValue([{ rank: 1, name: 'R', elo: 1 }]);

      await leaderboardService.forMode('reload').refreshCache('cron');

      expect(fs.writeFileSync).toHaveBeenCalledWith(expect.stringContaining('leaderboard_reload_cache.json'), expect.any(String));
    });
  });

  describe('Warm-instance RAM TTL reload', () => {
    const CONFIG = require('../../config/config');
    const RAM_TTL = CONFIG.CACHE.LEADERBOARD_RAM_TTL;

    test('does not re-read KV before LEADERBOARD_RAM_TTL elapses', async () => {
      kvStore.isConfigured.mockReturnValue(true);
      kvStore.get.mockResolvedValue({
        data: [{ rank: 106, name: 'ECP Clensh', elo: 3017 }],
        timestamp: now
      });

      await leaderboardService.initialize();
      jest.setSystemTime(now + RAM_TTL - 1000);

      expect(await leaderboardService.getEloByRank('#106 Unreal')).toBe(3017);
      expect(await leaderboardService.getNextRankInfo('#107 Unreal', 3014)).toEqual({
        targetRank: '#106',
        targetElo: 3017,
        eloNeeded: 3
      });
      expect(kvStore.get).toHaveBeenCalledTimes(1);
    });

    test('re-reads KV after LEADERBOARD_RAM_TTL elapses and updates getNextRankInfo / getEloByRank', async () => {
      kvStore.isConfigured.mockReturnValue(true);
      kvStore.get
        .mockResolvedValueOnce({
          data: [
            { rank: 105, name: 'Froztiny', elo: 3019 },
            { rank: 106, name: 'ECP Clensh', elo: 3017 }
          ],
          timestamp: now
        })
        .mockResolvedValueOnce({
          data: [
            { rank: 106, name: 'Dawgithan', elo: 3022 },
            { rank: 107, name: 'Froztiny', elo: 3019 }
          ],
          timestamp: now + RAM_TTL
        });

      await leaderboardService.initialize();
      expect(await leaderboardService.getNextRankInfo('#107 Unreal', 3019)).toBeNull();

      jest.setSystemTime(now + RAM_TTL);

      expect(await leaderboardService.getNextRankInfo('#107 Unreal', 3019)).toEqual({
        targetRank: '#106',
        targetElo: 3022,
        eloNeeded: 3
      });
      expect(await leaderboardService.getEloByRank('#106 Unreal')).toBe(3022);
      expect(kvStore.get).toHaveBeenCalledTimes(2);
    });

    test('deduplicates concurrent warm reloads after TTL expiry into a single kvStore.get call', async () => {
      kvStore.isConfigured.mockReturnValue(true);
      kvStore.get.mockResolvedValueOnce({
        data: [{ rank: 1, name: 'Leader', elo: 4500 }],
        timestamp: now
      });

      await leaderboardService.initialize();
      jest.setSystemTime(now + RAM_TTL);

      let resolveReload;
      kvStore.get.mockReturnValueOnce(new Promise(resolve => { resolveReload = resolve; }));

      const p1 = leaderboardService.getNextRankInfo('#2 Unreal', 4400);
      const p2 = leaderboardService.getEloByRank('#1 Unreal');
      const p3 = leaderboardService.getRankByName('Leader');

      resolveReload({
        data: [{ rank: 1, name: 'Leader', elo: 4530 }],
        timestamp: now + RAM_TTL
      });

      const [nextInfo, elo, rank] = await Promise.all([p1, p2, p3]);

      expect(kvStore.get).toHaveBeenCalledTimes(2);
      expect(nextInfo).toEqual({ targetRank: '#1', targetElo: 4530, eloNeeded: 130 });
      expect(elo).toBe(4530);
      expect(rank).toBe('#1 Unreal');
    });

    test('preserves cache and backs off for another TTL window when warm reload errors or returns empty', async () => {
      kvStore.isConfigured.mockReturnValue(true);
      kvStore.get.mockResolvedValueOnce({
        data: [{ rank: 1, name: 'Leader', elo: 4500 }],
        timestamp: now
      });

      await leaderboardService.initialize();

      jest.setSystemTime(now + RAM_TTL);
      kvStore.get.mockRejectedValueOnce(new Error('KV timeout'));
      expect(await leaderboardService.getEloByRank('#1 Unreal')).toBe(4500);
      expect(kvStore.get).toHaveBeenCalledTimes(2);
      expect(scraper.scrapeTopPlayers).not.toHaveBeenCalled();

      jest.setSystemTime(now + RAM_TTL + 60000);
      expect(await leaderboardService.getEloByRank('#1 Unreal')).toBe(4500);
      expect(kvStore.get).toHaveBeenCalledTimes(2);

      jest.setSystemTime(now + RAM_TTL * 2);
      kvStore.get.mockResolvedValueOnce(null);
      expect(await leaderboardService.getEloByRank('#1 Unreal')).toBe(4500);
      expect(kvStore.get).toHaveBeenCalledTimes(3);
      expect(scraper.scrapeTopPlayers).not.toHaveBeenCalled();

      jest.setSystemTime(now + RAM_TTL * 2 + 60000);
      expect(await leaderboardService.getEloByRank('#1 Unreal')).toBe(4500);
      expect(kvStore.get).toHaveBeenCalledTimes(3);
    });

    test('does not re-read KV immediately after an in-instance refreshCache resets lastStorageSyncTime', async () => {
      kvStore.isConfigured.mockReturnValue(true);
      kvStore.get.mockResolvedValueOnce({
        data: [{ rank: 1, name: 'Old', elo: 4000 }],
        timestamp: now
      });

      await leaderboardService.initialize();

      jest.setSystemTime(now + RAM_TTL - 1000);
      scraper.scrapeTopPlayers.mockResolvedValueOnce([{ rank: 1, name: 'Fresh', elo: 4600 }]);
      await leaderboardService.refreshCache('cron');

      jest.setSystemTime(now + RAM_TTL + 1000);
      expect(await leaderboardService.getEloByRank('#1 Unreal')).toBe(4600);
      expect(kvStore.get).toHaveBeenCalledTimes(1);
    });

    test('forMode("reload") reloads from "leaderboard:reload" independently when its TTL expires', async () => {
      kvStore.isConfigured.mockReturnValue(true);
      const reloadLb = leaderboardService.forMode('reload');

      kvStore.get
        .mockResolvedValueOnce({
          data: [{ rank: 3, name: 'ReloadGuy', elo: 20000 }],
          timestamp: now
        })
        .mockResolvedValueOnce({
          data: [{ rank: 3, name: 'ReloadGuy', elo: 20500 }],
          timestamp: now + RAM_TTL
        });

      await reloadLb.initialize();
      expect(await reloadLb.getEloByRank('#3 Unreal')).toBe(20000);

      jest.setSystemTime(now + RAM_TTL);
      expect(await reloadLb.getEloByRank('#3 Unreal')).toBe(20500);
      expect(kvStore.get).toHaveBeenNthCalledWith(1, 'leaderboard:reload', 1);
      expect(kvStore.get).toHaveBeenNthCalledWith(2, 'leaderboard:reload', 1);
    });
  });
});
