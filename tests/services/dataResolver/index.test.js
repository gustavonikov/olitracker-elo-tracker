/**
 * index.test.js - Orchestrator Validation Suite
 */

const { fetchPlayerData, scrapeTopPlayers } = require('../../../services/dataResolver/index');

// Mocking the entire ecosystem
jest.mock('../../../services/dataResolver/scraperFetcher');
jest.mock('../../../services/dataResolver/scraperParser');
jest.mock('../../../services/dataResolver/scraperTransformer');
jest.mock('../../../services/dataResolver/apiResolver');
jest.mock('../../../services/dataResolver/apiClient');
jest.mock('../../../services/dataResolver/apiAdapter');
jest.mock('../../../services/statsService');
jest.mock('../../../services/userService');
jest.mock('../../../services/securityService');
jest.mock('../../../utils/logger', () => ({
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
  debug: jest.fn()
}));

const fetcher = require('../../../services/dataResolver/scraperFetcher');
const parser = require('../../../services/dataResolver/scraperParser');
const transformer = require('../../../services/dataResolver/scraperTransformer');
const apiResolver = require('../../../services/dataResolver/apiResolver');
const apiClient = require('../../../services/dataResolver/apiClient');
const apiAdapter = require('../../../services/dataResolver/apiAdapter');
const userService = require('../../../services/userService');
const securityService = require('../../../services/securityService');

describe('Data Resolver Orchestrator (index.js)', () => {
  const EPIC_ID = 'e2922e0775964875bcf75f12fa2e3bea';

  beforeEach(() => {
    jest.clearAllMocks();
    transformer.transformPlayerData.mockImplementation(data => ({ ...data, _mocked: true }));
    securityService.isLockdownActive.mockResolvedValue(false);
    securityService.getLockdownRemaining.mockReturnValue(0);
  });

  describe('scrapeTopPlayers()', () => {
    let originalFetch;

    beforeEach(() => {
      originalFetch = global.fetch;
    });

    afterEach(() => {
      global.fetch = originalFetch;
    });

    test('[happy path] maps API payload to { rank, name, elo }[] with username → name', async () => {
      const payload = [
        { user_id: 'abc', username: '7VEN Emip', rank: 1, division: 21, elo: 125973 },
        { user_id: 'def', username: 'Emirrrsh.', rank: 2, division: 21, elo: 110505 }
      ];
      global.fetch = jest.fn()
        .mockResolvedValueOnce({ ok: true, json: jest.fn().mockResolvedValue(payload) })
        .mockResolvedValue({ ok: true, json: jest.fn().mockResolvedValue([]) });

      const res = await scrapeTopPlayers('boot');

      expect(res).toHaveLength(2);
      expect(res[0]).toEqual({ rank: 1, name: '7VEN Emip', elo: 125973 });
      expect(res[1]).toEqual({ rank: 2, name: 'Emirrrsh.', elo: 110505 });
      expect(global.fetch).toHaveBeenCalledWith(
        'https://olitracker.com/api/ranked/battle-royale?page=1',
        expect.objectContaining({ signal: expect.any(AbortSignal) })
      );
    });

    test('[pagination] stops early when a page returns an empty array', async () => {
      const page1 = [{ user_id: 'a', username: 'P1', rank: 1, division: 21, elo: 5000 }];
      global.fetch = jest.fn()
        .mockResolvedValueOnce({ ok: true, json: jest.fn().mockResolvedValue(page1) })
        .mockResolvedValue({ ok: true, json: jest.fn().mockResolvedValue([]) });

      const res = await scrapeTopPlayers('cron');

      expect(res).toHaveLength(1);
      expect(global.fetch).toHaveBeenCalledTimes(2);
    });

    test('[resilience] stops gracefully and returns accumulated players when API returns non-200 status', async () => {
      const page1 = [{ user_id: 'a', username: 'P1', rank: 1, division: 21, elo: 5000 }];
      global.fetch = jest.fn()
        .mockResolvedValueOnce({ ok: true, json: jest.fn().mockResolvedValue(page1) })
        .mockResolvedValueOnce({ ok: false, status: 500 });

      const res = await scrapeTopPlayers('cron');

      expect(res).toHaveLength(1);
      expect(res[0]).toEqual({ rank: 1, name: 'P1', elo: 5000 });
      expect(global.fetch).toHaveBeenCalledTimes(2);
    });

    test('[error] rethrows when fetch itself fails on page 1 (network error)', async () => {
      global.fetch = jest.fn().mockRejectedValue(new Error('ECONNREFUSED'));

      await expect(scrapeTopPlayers('cron')).rejects.toThrow('ECONNREFUSED');
    });

    test('[null guard] skips entries with null or missing username without crashing', async () => {
      const payload = [
        { user_id: 'abc', username: null, rank: 1, division: 21, elo: 125973 },
        { user_id: 'def', username: 'ValidPlayer', rank: 2, division: 21, elo: 110505 },
        { user_id: 'ghi', rank: 3, division: 21, elo: 90000 }
      ];
      global.fetch = jest.fn()
        .mockResolvedValueOnce({ ok: true, json: jest.fn().mockResolvedValue(payload) })
        .mockResolvedValue({ ok: true, json: jest.fn().mockResolvedValue([]) });

      const res = await scrapeTopPlayers('boot');

      expect(res).toHaveLength(1);
      expect(res[0]).toEqual({ rank: 2, name: 'ValidPlayer', elo: 110505 });
    });
  });

  describe('fetchPlayerData() — Logic Paths', () => {

    describe('UUID Fast-Path', () => {
      test('bypasses resolution and hits API directly if username is valid UUID', async () => {
        apiClient.fetchPlayerStats.mockResolvedValue({ cached_username: 'FastPlayer' });
        apiAdapter.adaptToDayBuckets.mockReturnValue({ dayBuckets: [] });

        const res = await fetchPlayerData(EPIC_ID);

        expect(res._usedFallback).toBe(false);
        expect(res._epicId).toBe(EPIC_ID);
        expect(apiResolver.fetchEpicId).not.toHaveBeenCalled();
        expect(apiClient.fetchPlayerStats).toHaveBeenCalledWith(EPIC_ID, 'web');
      });

      test('throws non-retriable error even in fast-path', async () => {
        apiClient.fetchPlayerStats.mockRejectedValue({ status: 404, message: 'Not found' });
        await expect(fetchPlayerData(EPIC_ID)).rejects.toMatchObject({ status: 404 });
      });

      test('throws 503 for retriable error in fast-path', async () => {
        apiClient.fetchPlayerStats.mockRejectedValue({ status: 429 });
        await expect(fetchPlayerData(EPIC_ID)).rejects.toMatchObject({ status: 503 });
      });

      test('falls back to scraper in fast-path if retriable error and fallbackUsername is provided', async () => {
        apiClient.fetchPlayerStats.mockRejectedValue({ status: 503 });
        fetcher.fetchPlayerPage.mockResolvedValue({ html: '<html></html>' });
        parser.parsePlayerPage.mockReturnValue({});

        const res = await fetchPlayerData(EPIC_ID, 'web', { fallbackUsername: 'FallbackUser' });

        expect(res._usedFallback).toBe(true);
        expect(res._epicId).toBe(EPIC_ID);
        expect(fetcher.fetchPlayerPage).toHaveBeenCalledWith('FallbackUser');
      });

      test('throws unified error in fast-path if both API and fallback scraper fail', async () => {
        apiClient.fetchPlayerStats.mockRejectedValue({ status: 503 });
        fetcher.fetchPlayerPage.mockRejectedValue({ status: 500, message: 'Scraper broken' });

        await expect(fetchPlayerData(EPIC_ID, 'web', { fallbackUsername: 'FallbackUser' }))
          .rejects.toThrow(/Both API and scraper failed/);
      });

      test('[anti-bot] fast-path: scraper 403 (Cloudflare challenge) is normalized to 503 — must not kill overlay loop', async () => {
        apiClient.fetchPlayerStats.mockRejectedValue({ status: 503 });
        fetcher.fetchPlayerPage.mockRejectedValue({ status: 403, message: 'Anti-bot challenge detected.' });

        const err = await fetchPlayerData(EPIC_ID, 'web', { fallbackUsername: 'FadingLyfe' })
          .catch(e => e);
        expect(err.status).toBe(503);
        expect(err.status).not.toBe(403);
      });
    });

    describe('Strategy Selection', () => {
      test('uses primary API path for registered players', async () => {
        userService.getEpicIdByPlayerName.mockResolvedValue(EPIC_ID);
        apiClient.fetchPlayerStats.mockResolvedValue({ cached_username: 'Registered' });
        apiAdapter.adaptToDayBuckets.mockReturnValue({});

        const res = await fetchPlayerData('RegisteredPlayer');

        expect(res._usedFallback).toBe(false);
        expect(apiClient.fetchPlayerStats).toHaveBeenCalledWith(EPIC_ID, 'web');
      });

      test('resolves anonymous players via search API before hitting stats', async () => {
        userService.getEpicIdByPlayerName.mockResolvedValue(null);
        apiResolver.fetchEpicId.mockResolvedValue(EPIC_ID);
        apiClient.fetchPlayerStats.mockResolvedValue({});
        apiAdapter.adaptToDayBuckets.mockReturnValue({});

        const _res = await fetchPlayerData('AnonPlayer');

        expect(apiResolver.fetchEpicId).toHaveBeenCalledWith('AnonPlayer');
        expect(apiClient.fetchPlayerStats).toHaveBeenCalledWith(EPIC_ID, 'web');
      });
    });

    describe('Failover Logic', () => {
      test('falls back to scraper if search resolution fails (retriable)', async () => {
        userService.getEpicIdByPlayerName.mockResolvedValue(null);
        apiResolver.fetchEpicId.mockRejectedValue({ status: 500 }); // Retriable search error
        fetcher.fetchPlayerPage.mockResolvedValue({ html: '<html></html>' });
        parser.parsePlayerPage.mockReturnValue({ dayBuckets: [] });

        const res = await fetchPlayerData('BrokenPlayer');

        expect(res._usedFallback).toBe(true);
        expect(fetcher.fetchPlayerPage).toHaveBeenCalledWith('BrokenPlayer');
      });

      test('logs warning when search fails', async () => {
        userService.getEpicIdByPlayerName.mockResolvedValue(null);
        apiResolver.fetchEpicId.mockRejectedValue({ status: 404 });
        fetcher.fetchPlayerPage.mockResolvedValue({ html: '<html></html>' });
        parser.parsePlayerPage.mockReturnValue({ dayBuckets: [] });

        await fetchPlayerData('WarnPlayer');
        const logger = require('../../../utils/logger');
        expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('Search failed for \'WarnPlayer\''));
      });

      test('falls back to scraper if stats API returns 429 (Rate Limit)', async () => {
        userService.getEpicIdByPlayerName.mockResolvedValue(EPIC_ID);
        apiClient.fetchPlayerStats.mockRejectedValue({ status: 429 });
        fetcher.fetchPlayerPage.mockResolvedValue({ html: '<html></html>' });
        parser.parsePlayerPage.mockReturnValue({});

        const res = await fetchPlayerData('LimitedPlayer');

        expect(res._usedFallback).toBe(true);
        expect(fetcher.fetchPlayerPage).toHaveBeenCalledWith('LimitedPlayer');
      });

      test('falls back to scraper if stats API times out (408)', async () => {
        userService.getEpicIdByPlayerName.mockResolvedValue(EPIC_ID);
        apiClient.fetchPlayerStats.mockRejectedValue({ status: 408, message: 'Request timed out after 8000ms' });
        fetcher.fetchPlayerPage.mockResolvedValue({ html: '<html></html>' });
        parser.parsePlayerPage.mockReturnValue({});

        const res = await fetchPlayerData('SlowApiPlayer');

        expect(res._usedFallback).toBe(true);
        expect(fetcher.fetchPlayerPage).toHaveBeenCalledWith('SlowApiPlayer');
      });

      test('throws unified error if both API and Scraper fail', async () => {
        userService.getEpicIdByPlayerName.mockResolvedValue(EPIC_ID);
        apiClient.fetchPlayerStats.mockRejectedValue({ status: 503 });
        fetcher.fetchPlayerPage.mockRejectedValue({ status: 403, message: 'Scraper Block' });

        await expect(fetchPlayerData('UnluckyPlayer'))
          .rejects.toThrow(/Both API and scraper failed/);
      });

      test('[anti-bot] api+scraper path: scraper 403 (Cloudflare challenge) is normalized to 503 — must not kill overlay loop', async () => {
        userService.getEpicIdByPlayerName.mockResolvedValue(EPIC_ID);
        apiClient.fetchPlayerStats.mockRejectedValue({ status: 503 });
        fetcher.fetchPlayerPage.mockRejectedValue({ status: 403, message: 'Anti-bot challenge detected.' });

        const err = await fetchPlayerData('FadingLyfe').catch(e => e);
        expect(err.status).toBe(503);
        expect(err.status).not.toBe(403);
      });

      test('throws unified error if search fails AND scraper fails (line 163)', async () => {
        userService.getEpicIdByPlayerName.mockResolvedValue(null);
        apiResolver.fetchEpicId.mockRejectedValue({ status: 500, message: 'Search Down' });
        fetcher.fetchPlayerPage.mockRejectedValue({ status: 503, message: 'Scraper Down' });

        await expect(fetchPlayerData('TotalFailure'))
          .rejects.toThrow(/Scraper Down/);
      });

      test('[anti-bot] search-fail path: scraper 403 (Cloudflare challenge) is normalized to 503 — must not kill overlay loop', async () => {
        userService.getEpicIdByPlayerName.mockResolvedValue(null);
        apiResolver.fetchEpicId.mockRejectedValue({ status: 500, message: 'Search Down' });
        fetcher.fetchPlayerPage.mockRejectedValue({ status: 403, message: 'Anti-bot challenge detected.' });

        const err = await fetchPlayerData('FadingLyfe').catch(e => e);
        expect(err.status).toBe(503);
        expect(err.status).not.toBe(403);
      });

      test('does not fallback and rethrows for 404 (Not Found) non-retriable', async () => {
        userService.getEpicIdByPlayerName.mockResolvedValue(EPIC_ID);
        apiClient.fetchPlayerStats.mockRejectedValue({ status: 404, message: 'DNE' });

        await expect(fetchPlayerData('MissingPlayer')).rejects.toMatchObject({ status: 404 });
        expect(fetcher.fetchPlayerPage).not.toHaveBeenCalled();
      });
    });

    describe('Lockdown Guard in _useScraper', () => {
      test('lockdown error propagates with isLockdown flag intact through catch chain (API 429 → scraper blocked)', async () => {
        userService.getEpicIdByPlayerName.mockResolvedValue(EPIC_ID);
        apiClient.fetchPlayerStats.mockRejectedValue({ status: 429 });
        securityService.isLockdownActive.mockResolvedValue(true);
        securityService.getLockdownRemaining.mockReturnValue(1200000);

        await expect(fetchPlayerData('LockedPlayer')).rejects.toMatchObject({ status: 503, isLockdown: true });
        expect(fetcher.fetchPlayerPage).not.toHaveBeenCalled();
      });
    });
  });

  describe('__injectMockInstance()', () => {
    test('forwards mock instance to fetcher (line 38)', () => {
      const mock = jest.fn();
      const { __injectMockInstance: inject } = require('../../../services/dataResolver/index');
      inject(mock);
      expect(fetcher.__injectMockInstance).toHaveBeenCalledWith(mock);
    });
  });

  describe('Internal Helper: _getPersistedEpicId (line 80)', () => {
    test('returns null if UserService throws', async () => {
      userService.getEpicIdByPlayerName.mockRejectedValue(new Error('DB Down'));
      // Using fetchPlayerData to trigger _getPersistedEpicId
      // and mocking subsequent path to avoid extra errors
      apiResolver.fetchEpicId.mockResolvedValue('some-id');
      apiClient.fetchPlayerStats.mockResolvedValue({});
      apiAdapter.adaptToDayBuckets.mockReturnValue({});

      await fetchPlayerData('some-player');
      expect(userService.getEpicIdByPlayerName).toHaveBeenCalledWith('some-player');
      expect(apiResolver.fetchEpicId).toHaveBeenCalled();
    });
  });
});
