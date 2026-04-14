/**
 * @file statsService.test.js
 * @description Unit tests for statsService, focusing on telemetry recording and DTO aggregation.
 */

let statsService;
let kvStore;

describe('statsService — Telemetry & Aggregation', () => {
  const now = new Date('2026-04-13T12:00:00Z').getTime();
  const today = '2026-04-13';

  beforeAll(() => {
    jest.mock('../../utils/logger', () => ({
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
      debug: jest.fn()
    }));
    jest.mock('../../utils/kvStore');
    jest.mock('../../utils/utils');
    jest.mock('../../services/dataResolver/scraperFetcher');
    kvStore = require('../../utils/kvStore');
  });

  afterAll(() => {
    jest.unmock('../../utils/logger');
    jest.unmock('../../utils/kvStore');
    jest.unmock('../../utils/utils');
    jest.unmock('../../services/dataResolver/scraperFetcher');
  });
  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    jest.useFakeTimers();
    jest.setSystemTime(now);

    kvStore = require('../../utils/kvStore');
    kvStore.isConfigured.mockReturnValue(true);
    kvStore.pipeline.mockResolvedValue([]);
    kvStore.run.mockResolvedValue('OK');
    kvStore.zadd.mockResolvedValue(1);
    kvStore.zrange.mockResolvedValue([]);
    kvStore.redisArrayToObject.mockImplementation((arr) => {
      if (!arr || !Array.isArray(arr)) return {};
      const obj = {};
      for (let i = 0; i < arr.length; i += 2) obj[arr[i]] = arr[i+1];
      return obj;
    });

    statsService = require('../../services/statsService');
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.clearAllMocks();
  });

  describe('recordDataFetch', () => {
    test('should pipeline increments for daily and hourly counters', async () => {
      await statsService.recordDataFetch('overlay', 'player', 'RealNikov', 'api');

      expect(kvStore.pipeline).toHaveBeenCalledWith(expect.arrayContaining([
        ['HINCRBY', `stats:v2:data:${today}`, 'H:12:overlay:player', '1'],
        ['HINCRBY', 'stats:v2:dailyScrapes', today, '1'],
        ['HINCRBY', `stats:v2:data:${today}`, 'M:12:overlay:api', '1']
      ]));

      expect(kvStore.pipeline).toHaveBeenCalledWith([
        ['HINCRBY', 'stats:v2:playerScrapes', today, '1'],
        ['SADD', `stats:v2:active:${today}`, 'RealNikov']
      ]);
    });

    test('should handle missing fetchMethod gracefully', async () => {
      await statsService.recordDataFetch('cron', 'leaderboard');

      const firstCall = kvStore.pipeline.mock.calls[0][0];
      expect(firstCall.some(cmd => cmd[2]?.startsWith('M:'))).toBe(false);
    });
  });

  describe('recordOverlayActivity', () => {
    test('should use zadd to record concurrency heartbeats', async () => {
      await statsService.recordOverlayActivity('RealNikov', 'Twitch');

      expect(kvStore.zadd).toHaveBeenCalledWith(
        'stats:v2:activeOverlays',
        now,
        'RealNikov:twitch'
      );
    });

    test('should log error if zadd fails', async () => {
      const logger = require('../../utils/logger');
      kvStore.zadd.mockRejectedValueOnce(new Error('Redis Full'));
      await statsService.recordOverlayActivity('RealNikov');
      expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('Redis Full'));
    });
  });

  describe('getActiveUniquePlayersCount', () => {
    test('should return count of unique players from ZSET members', async () => {
      kvStore.run.mockResolvedValueOnce(['p1:twitch', 'p1:tiktok', 'p2:twitch']);
      
      const count = await statsService.getActiveUniquePlayersCount();
      expect(count).toBe(2);
      expect(kvStore.run).toHaveBeenCalledWith(['ZRANGE', 'stats:v2:activeOverlays', expect.any(String), '+inf', 'BYSCORE']);
    });

    test('should return 0 for empty results', async () => {
      kvStore.run.mockResolvedValueOnce([]);
      const count = await statsService.getActiveUniquePlayersCount();
      expect(count).toBe(0);
    });

    test('should return cached value if called within 30s', async () => {
      kvStore.run.mockResolvedValueOnce(['p1']);
      await statsService.getActiveUniquePlayersCount();
      
      // Second call immediately
      const count = await statsService.getActiveUniquePlayersCount();
      expect(kvStore.run).toHaveBeenCalledTimes(1); 
      expect(count).toBe(1);
    });
  });

  describe('Tracking Management', () => {
    test('isPlayerTracked returns true if score exists', async () => {
      kvStore.run.mockResolvedValueOnce('123456');
      const is = await statsService.isPlayerTracked('niko');
      expect(is).toBe(true);
    });

    test('isPlayerTracked returns false on error', async () => {
      kvStore.run.mockRejectedValueOnce(new Error('fail'));
      const is = await statsService.isPlayerTracked('niko');
      expect(is).toBe(false);
    });

    test('recordTrackedPlayer adds to ZSET', async () => {
      await statsService.recordTrackedPlayer('niko');
      expect(kvStore.zadd).toHaveBeenCalledWith('stats:v2:tracked_players', now, 'niko');
    });

    test('getTrackedPlayersList returns sorted list', async () => {
      kvStore.zrange.mockResolvedValueOnce(['playerA', 'playerB']);
      const list = await statsService.getTrackedPlayersList();
      expect(list).toEqual(['playerA', 'playerB']);
    });
  });

  describe('getAllStats', () => {
    test('should transform raw Redis results into dashboard DTOs', async () => {
      kvStore.pipeline.mockResolvedValueOnce([
        { result: [today, '100'] },
        { result: [today, '50'] },
        { result: ['totalScrapes', '500'] },
        { result: ['niko:twitch', now.toString()] },
        { result: [JSON.stringify({ msg: 'Forbidden', code: 403, time: new Date(now).toISOString() })] },
        { result: ['niko'] },
        { result: ['old'] },
        { result: ['niko'] },
        { result: ['H:12:overlay:player', '10', 'M:12:overlay:api', '10'] },
        { result: [] },
        { result: 1 }
      ]);

      const stats = await statsService.getAllStats();

      expect(stats.summary.total_48h_scrapes).toBe(10);
      expect(stats.uniquePlayersCount).toBe(1);
      expect(stats.concurrentCount).toBe(1);
      expect(stats.recentErrors[0].code).toBe(403);
      expect(stats.hourly[`${today}T12:00:00Z`].Overlay).toEqual({ total: 10, api: 10, scraper: 0 });
    });

    test('should remain resilient to partial pipeline failures', async () => {
      kvStore.pipeline.mockResolvedValueOnce([
        { result: [today, '100'] },
        { error: 'Redis Timeout' }, 
        { result: ['totalScrapes', '500'] },
        { result: [] }, { result: [] }, { result: [] }, { result: [] }, { result: [] }, { result: [] }, { result: [] }, { result: [] }
      ]);

      const stats = await statsService.getAllStats();
      expect(stats.summary).toBeDefined();
      expect(stats.uniquePlayersCount).toBe(0); 
    });

    test('should physically prune errors older than 48 hours via LREM', async () => {
      const oldTime = new Date(now - 172800001).toISOString(); // 48h + 1ms
      const oldError = JSON.stringify({ msg: 'Stale', time: oldTime });
      
      kvStore.pipeline.mockResolvedValueOnce([
        { result: [] }, { result: [] }, { result: [] }, { result: [] },
        { result: [oldError] }, // Stale error in the list
        { result: [] }, { result: [] }, { result: [] }, { result: [] }, { result: [] }, { result: [] }
      ]);

      await statsService.getAllStats();

      // Should have triggered LREM for the stale error
      expect(kvStore.run).toHaveBeenCalledWith(['LREM', 'stats:v2:recent_errors', '0', oldError]);
    });
  });

  describe('recordError', () => {
    test('should only record 403 and 429 codes', async () => {
      await statsService.recordError('overlay', 'fetch', 200, 'Success');
      expect(kvStore.pipeline).not.toHaveBeenCalled();

      await statsService.recordError('overlay', 'fetch', 403, 'Blocked');
      expect(kvStore.pipeline).toHaveBeenCalled();
    });

    test('should LPUSH and LTRIM the error log', async () => {
      await statsService.recordError('overlay', 'fetch', 429, 'Rate Limit');

      const pipe = kvStore.pipeline.mock.calls[0][0];
      expect(pipe).toContainEqual(['LPUSH', 'stats:v2:recent_errors', expect.stringContaining('Rate Limit')]);
      expect(pipe).toContainEqual(['LTRIM', 'stats:v2:recent_errors', '0', '19']);
    });
  });

  describe('Edge Case Coverage', () => {
    test('recordDataFetch handles exceptions silently', async () => {
      kvStore.pipeline.mockRejectedValueOnce(new Error('Pipe fail'));
      await expect(statsService.recordDataFetch()).resolves.not.toThrow();
    });

    test('getAllStats throws when pipeline fails', async () => {
      kvStore.pipeline.mockRejectedValueOnce(new Error('Fatal'));
      await expect(statsService.getAllStats()).rejects.toThrow('Fatal');
    });

    test('getActiveUniquePlayersCount handles empty/bad results', async () => {
      kvStore.run.mockResolvedValueOnce(null);
      const count = await statsService.getActiveUniquePlayersCount(60);
      expect(count).toBe(0);
    });

    test('getActiveUniquePlayersCount handles exceptions with cache fallback', async () => {
      kvStore.run.mockRejectedValueOnce(new Error('KV Fail'));
      const count = await statsService.getActiveUniquePlayersCount();
      expect(typeof count).toBe('number');
    });

    test('isPlayerTracked handles missing identifier', async () => {
      expect(await statsService.isPlayerTracked(null)).toBe(false);
    });

    test('recordTrackedPlayer handles missing identifier', async () => {
      await statsService.recordTrackedPlayer(null);
      expect(kvStore.zadd).not.toHaveBeenCalled();
    });
  });
 
  describe('pulseTrackedPlayers (Ghost Protocol)', () => {
    let scraperFetcher;
    let Utils;
 
    beforeEach(() => {
      scraperFetcher = require('../../services/dataResolver/scraperFetcher');
      Utils = require('../../utils/utils');
      
      scraperFetcher.fetchPlayerPage.mockResolvedValue({ status: 200 });
      Utils.sleep.mockResolvedValue();
      
      kvStore.zrange.mockResolvedValue(['player1', 'player2']);
    });
 
    test('should execute Double-Pulse (2 hits) for each player', async () => {
      const result = await statsService.pulseTrackedPlayers();
 
      expect(result.count).toBe(2);
      // 2 players * 2 hits = 4 calls
      expect(scraperFetcher.fetchPlayerPage).toHaveBeenCalledTimes(4);
      expect(scraperFetcher.fetchPlayerPage).toHaveBeenCalledWith('player1');
      expect(scraperFetcher.fetchPlayerPage).toHaveBeenCalledWith('player2');
    });
 
    test('should wait 2s between pulses for each player', async () => {
      await statsService.pulseTrackedPlayers();
      
      // 2s dwell time * 2 players = 2 calls to sleep(2000)
      // + jitter for the second player (1 call)
      expect(Utils.sleep).toHaveBeenCalledWith(2000);
    });
 
    test('should remain resilient if one player pulse fails', async () => {
      scraperFetcher.fetchPlayerPage
        .mockRejectedValueOnce(new Error('Hit 1 Fail'))
        .mockResolvedValue({ status: 200 }); // Sequential hits continue
 
      const result = await statsService.pulseTrackedPlayers();
 
      expect(result.count).toBe(2);
      // Even if player1 fails, it should attempt player2
      expect(scraperFetcher.fetchPlayerPage).toHaveBeenCalledWith('player2');
    });
 
    test('should skip correctly if no players are tracked', async () => {
      kvStore.zrange.mockResolvedValueOnce([]);
      const result = await statsService.pulseTrackedPlayers();
      expect(result.count).toBe(0);
      expect(scraperFetcher.fetchPlayerPage).not.toHaveBeenCalled();
    });
  });
});
