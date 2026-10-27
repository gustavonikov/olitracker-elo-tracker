/**
 * index.test.js - Data Resolver Orchestrator Suite
 */

const { fetchPlayerData, scrapeTopPlayers } = require('../../../services/dataResolver/index');

jest.mock('../../../services/dataResolver/scraperTransformer');
jest.mock('../../../services/dataResolver/apiResolver');
jest.mock('../../../services/dataResolver/apiClient');
jest.mock('../../../services/dataResolver/apiAdapter');
jest.mock('../../../services/statsService');
jest.mock('../../../services/userService');
jest.mock('../../../utils/discordNotifier', () => ({
  notifyApiFailure: jest.fn().mockResolvedValue(undefined)
}));
jest.mock('../../../utils/logger', () => ({
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
  debug: jest.fn()
}));

const transformer = require('../../../services/dataResolver/scraperTransformer');
const apiResolver = require('../../../services/dataResolver/apiResolver');
const apiClient = require('../../../services/dataResolver/apiClient');
const apiAdapter = require('../../../services/dataResolver/apiAdapter');
const userService = require('../../../services/userService');
const discordNotifier = require('../../../utils/discordNotifier');

describe('Data Resolver Orchestrator (index.js)', () => {
  const EPIC_ID = 'e2922e0775964875bcf75f12fa2e3bea';

  beforeEach(() => {
    jest.clearAllMocks();
    transformer.transformPlayerData.mockImplementation(data => ({ ...data, _mocked: true }));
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

    test('[resilience] preserves page 1 results if subsequent page throws network error', async () => {
      const page1 = [{ user_id: 'a', username: 'P1', rank: 1, division: 21, elo: 5000 }];
      global.fetch = jest.fn()
        .mockResolvedValueOnce({ ok: true, json: jest.fn().mockResolvedValue(page1) })
        .mockRejectedValueOnce(new Error('Network error on page 2'));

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

    test('[mode: reload] fetches the Reload endpoint and maps to { rank, name, elo }[]', async () => {
      const payload = [
        { user_id: 'abc', username: 'Jxm 7', rank: 1, division: 21, elo: 68979 }
      ];
      global.fetch = jest.fn()
        .mockResolvedValueOnce({ ok: true, json: jest.fn().mockResolvedValue(payload) })
        .mockResolvedValue({ ok: true, json: jest.fn().mockResolvedValue([]) });

      const res = await scrapeTopPlayers('cron', 'reload');

      expect(res).toEqual([{ rank: 1, name: 'Jxm 7', elo: 68979 }]);
      expect(global.fetch).toHaveBeenCalledWith(
        'https://olitracker.com/api/ranked/reload?page=1',
        expect.objectContaining({ signal: expect.any(AbortSignal) })
      );
    });

    test('[mode: reload] paginates up to the registry page count (5 pages)', async () => {
      const page = [{ user_id: 'a', username: 'P', rank: 1, division: 21, elo: 1000 }];
      global.fetch = jest.fn().mockResolvedValue({ ok: true, json: jest.fn().mockResolvedValue(page) });

      await scrapeTopPlayers('cron', 'reload');

      expect(global.fetch).toHaveBeenCalledTimes(5);
      expect(global.fetch).toHaveBeenLastCalledWith(
        'https://olitracker.com/api/ranked/reload?page=5',
        expect.any(Object)
      );
    });

    test('[mode: unknown] falls back to the BR endpoint', async () => {
      global.fetch = jest.fn().mockResolvedValue({ ok: true, json: jest.fn().mockResolvedValue([]) });

      await scrapeTopPlayers('cron', 'does-not-exist');

      expect(global.fetch).toHaveBeenCalledWith(
        'https://olitracker.com/api/ranked/battle-royale?page=1',
        expect.any(Object)
      );
    });
  });

  describe('fetchPlayerData() — Logic Paths', () => {

    describe('UUID Fast-Path', () => {
      test('bypasses resolution and hits API directly if username is valid UUID', async () => {
        apiClient.fetchPlayerStats.mockResolvedValue({ cached_username: 'FastPlayer' });
        apiAdapter.adaptToDayBuckets.mockReturnValue({ dayBuckets: [] });

        const res = await fetchPlayerData(EPIC_ID);

        expect(res._epicId).toBe(EPIC_ID);
        expect(apiResolver.fetchEpicId).not.toHaveBeenCalled();
        expect(apiClient.fetchPlayerStats).toHaveBeenCalledWith(EPIC_ID, 'web');
      });

      test('throws non-retriable error preserving upstream details', async () => {
        apiClient.fetchPlayerStats.mockRejectedValue({ status: 404, message: 'Not found', body: '{"error":"Not Found"}' });
        const err = await fetchPlayerData(EPIC_ID).catch(e => e);
        expect(err.status).toBe(404);
        expect(err.upstreamStatus).toBe(404);
        expect(err.upstreamBody).toBe('{"error":"Not Found"}');
        expect(err.upstreamStep).toBe('stats');
      });

      test('retries on 429/5xx and throws 503 if retry also fails', async () => {
        apiClient.fetchPlayerStats.mockRejectedValue({ status: 429, message: 'Too many requests' });
        const err = await fetchPlayerData(EPIC_ID).catch(e => e);
        expect(apiClient.fetchPlayerStats).toHaveBeenCalledTimes(2);
        expect(err.status).toBe(503);
        expect(err.upstreamStatus).toBe(429);
      });

      test('retries on 500 and succeeds if retry works', async () => {
        apiClient.fetchPlayerStats
          .mockRejectedValueOnce({ status: 500, message: 'Internal error' })
          .mockResolvedValueOnce({ cached_username: 'Recovered' });
        apiAdapter.adaptToDayBuckets.mockReturnValue({ dayBuckets: [] });

        const res = await fetchPlayerData(EPIC_ID);
        expect(apiClient.fetchPlayerStats).toHaveBeenCalledTimes(2);
        expect(res._epicId).toBe(EPIC_ID);
      });
    });

    describe('Strategy Selection', () => {
      test('uses primary API path for registered players', async () => {
        userService.getEpicIdByPlayerName.mockResolvedValue(EPIC_ID);
        apiClient.fetchPlayerStats.mockResolvedValue({ cached_username: 'Registered' });
        apiAdapter.adaptToDayBuckets.mockReturnValue({});

        const res = await fetchPlayerData('RegisteredPlayer');

        expect(res._epicId).toBe(EPIC_ID);
        expect(apiClient.fetchPlayerStats).toHaveBeenCalledWith(EPIC_ID, 'web');
      });

      test('resolves anonymous players via search API before hitting stats', async () => {
        userService.getEpicIdByPlayerName.mockResolvedValue(null);
        apiResolver.fetchEpicId.mockResolvedValue(EPIC_ID);
        apiClient.fetchPlayerStats.mockResolvedValue({});
        apiAdapter.adaptToDayBuckets.mockReturnValue({});

        await fetchPlayerData('AnonPlayer');

        expect(apiResolver.fetchEpicId).toHaveBeenCalledWith('AnonPlayer');
        expect(apiClient.fetchPlayerStats).toHaveBeenCalledWith(EPIC_ID, 'web');
      });

      test('forwards mode to adaptToDayBuckets (default br)', async () => {
        userService.getEpicIdByPlayerName.mockResolvedValue(EPIC_ID);
        apiClient.fetchPlayerStats.mockResolvedValue({ cached_username: 'Registered' });
        apiAdapter.adaptToDayBuckets.mockReturnValue({});

        await fetchPlayerData('RegisteredPlayer');
        expect(apiAdapter.adaptToDayBuckets).toHaveBeenLastCalledWith(expect.any(Object), expect.any(String), 'br');

        await fetchPlayerData('RegisteredPlayer', 'overlay', { mode: 'reload' });
        expect(apiAdapter.adaptToDayBuckets).toHaveBeenLastCalledWith(expect.any(Object), expect.any(String), 'reload');
      });
    });

    describe('Error Handling', () => {
      test('throws with upstreamStep=search when search resolution fails and skips discord on 404', async () => {
        userService.getEpicIdByPlayerName.mockResolvedValue(null);
        apiResolver.fetchEpicId.mockRejectedValue({ status: 404, message: 'Player not found', body: '{"error":"Player not found"}' });

        const err = await fetchPlayerData('BrokenPlayer').catch(e => e);

        expect(err.status).toBe(404);
        expect(err.upstreamStatus).toBe(404);
        expect(err.upstreamStep).toBe('search');
        expect(err.upstreamBody).toBe('{"error":"Player not found"}');
        expect(discordNotifier.notifyApiFailure).not.toHaveBeenCalled();
      });

      test('normalizes 408 timeout to 503 with upstream details and dispatches Discord alert', async () => {
        userService.getEpicIdByPlayerName.mockResolvedValue(EPIC_ID);
        apiClient.fetchPlayerStats.mockRejectedValue({ status: 408, message: 'Request timed out after 8000ms' });

        const err = await fetchPlayerData('SlowApiPlayer').catch(e => e);

        expect(apiClient.fetchPlayerStats).toHaveBeenCalledTimes(1);
        expect(err.status).toBe(503);
        expect(err.upstreamStatus).toBe(408);
        expect(err.upstreamStep).toBe('stats');
        expect(discordNotifier.notifyApiFailure).toHaveBeenCalledWith(expect.objectContaining({
          status: 408,
          step: 'stats'
        }));
      });
    });
  });

  describe('Internal Helper: _getPersistedEpicId', () => {
    test('returns null if UserService throws', async () => {
      userService.getEpicIdByPlayerName.mockRejectedValue(new Error('DB Down'));
      apiResolver.fetchEpicId.mockResolvedValue('some-id');
      apiClient.fetchPlayerStats.mockResolvedValue({});
      apiAdapter.adaptToDayBuckets.mockReturnValue({});

      await fetchPlayerData('some-player');
      expect(userService.getEpicIdByPlayerName).toHaveBeenCalledWith('some-player');
      expect(apiResolver.fetchEpicId).toHaveBeenCalled();
    });
  });
});
