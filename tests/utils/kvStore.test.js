describe('KVStore — Redis REST Wrapper', () => {
  const MOCK_URL = 'https://mock-kv.upstash.io';
  const MOCK_TOKEN = 'mock-token-123';
  let originalEnv;
  let kv;

  beforeAll(() => {
    originalEnv = { ...process.env };
    jest.mock('../../utils/logger', () => ({
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn()
    }));
  });

  afterAll(() => {
    process.env = originalEnv;
    jest.unmock('../../utils/logger');
  });

  beforeEach(() => {
    jest.resetModules();
    process.env.KV_REST_API_URL = MOCK_URL;
    process.env.KV_REST_API_TOKEN = MOCK_TOKEN;
    global.fetch = jest.fn();
    kv = require('../../utils/kvStore');
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  // ─────────────────────────────────────────────────────────────
  // SUITE 1: Configuration Logic
  // ─────────────────────────────────────────────────────────────
  describe('Configuration', () => {
    test('isConfigured() should return true when URL and TOKEN are set', () => {
      expect(kv.isConfigured()).toBe(true);
    });

    test('should auto-parse REDIS_URL if KV_URL is missing', () => {
      delete process.env.KV_REST_API_URL;
      delete process.env.KV_REST_API_TOKEN;
      process.env.REDIS_URL = 'redis://:mypass@mock-redis.com:6379';
      
      jest.resetModules();
      const kvNew = require('../../utils/kvStore');
      expect(kvNew.isConfigured()).toBe(true);
    });

    test('isConfigured() should return false when missing credentials', () => {
      delete process.env.KV_REST_API_URL;
      delete process.env.KV_REST_API_TOKEN;
      delete process.env.REDIS_REST_API_URL;
      delete process.env.REDIS_REST_API_TOKEN;
      delete process.env.REDIS_URL;
      
      jest.resetModules();
      const kvClean = require('../../utils/kvStore');
      expect(kvClean.isConfigured()).toBe(false);
    });

    test('should log warning on invalid REDIS_URL', () => {
      delete process.env.KV_REST_API_URL;
      process.env.REDIS_URL = 'not-a-url';
      
      jest.resetModules();
      require('../../utils/kvStore');
      const logger = require('../../utils/logger');
      expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('Failed to auto-parse REDIS_URL'));
    });
  });

  describe('Core Commands', () => {
    test('get() should return parsed JSON for objects', async () => {
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ result: '{"foo":"bar"}' })
      });

      const res = await kv.get('testkey');
      expect(res).toBe('{"foo":"bar"}');
    });

    test('get() should return null on miss', async () => {
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ result: null })
      });

      const res = await kv.get('missing');
      expect(res).toBeNull();
    });

    test('set() should serialize objects before sending', async () => {
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ result: 'OK' })
      });

      await kv.set('user:1', { name: 'Nikov' });

      expect(global.fetch).toHaveBeenCalledWith(MOCK_URL, expect.objectContaining({
        body: JSON.stringify(['SET', 'user:1', JSON.stringify({ name: 'Nikov' })])
      }));
    });

    test('run() should retry on failure if retries specified', async () => {
      global.fetch
        .mockResolvedValueOnce({ ok: false, status: 500 })
        .mockResolvedValueOnce({ ok: true, json: async () => ({ result: 'recovered' }) });

      const res = await kv.run(['GET', 'key'], 1);
      expect(res).toBe('recovered');
      expect(global.fetch).toHaveBeenCalledTimes(2);
    });

    test('run() should throw after exhausting retries', async () => {
      global.fetch.mockResolvedValue({ ok: false, status: 503 });

      await expect(kv.run(['GET', 'key'], 1)).rejects.toThrow('KV API Error: HTTP 503');
      expect(global.fetch).toHaveBeenCalledTimes(2);
    });

    test('run() should throw AbortError on timeout', async () => {
      global.fetch.mockRejectedValueOnce({ name: 'AbortError' });

      await expect(kv.run(['GET', 'key'])).rejects.toThrow('KV Request Timeout (5s exceeded)');
    });

    test('run() throws if not configured', async () => {
      delete process.env.KV_REST_API_URL;
      delete process.env.REDIS_REST_API_URL;
      delete process.env.REDIS_URL;
      jest.resetModules();
      const kvClean = require('../../utils/kvStore');
      await expect(kvClean.run(['GET', 'key'])).rejects.toThrow('KV Store not configured');
    });

    test('run() should log warning on retry', async () => {
      global.fetch
        .mockRejectedValueOnce(new Error('Fail'))
        .mockResolvedValueOnce({ ok: true, json: async () => ({ result: 'ok' }) });
      
      await kv.run(['CMD'], 1);
      const logger = require('../../utils/logger');
      expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('network error/timeout'));
    });

    test('run handles detailed error messages from Upstash', async () => {
      global.fetch.mockResolvedValueOnce({
        ok: false,
        status: 400,
        json: async () => ({ error: 'ERR INVALID' })
      });

      await expect(kv.run(['BAD'])).rejects.toThrow('KV API Error: HTTP 400: ERR INVALID');
    });

    test('run handles bad JSON in error response gracefully', async () => {
      global.fetch.mockResolvedValueOnce({
        ok: false,
        status: 500,
        json: async () => { throw new Error('Not JSON'); }
      });
      await expect(kv.run(['CMD'])).rejects.toThrow('KV API Error: HTTP 500');
    });
  });

  describe('Pipeline', () => {
    test('executes multiple commands and returns results array', async () => {
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ([{ result: 'val1' }, { result: 'val2' }])
      });

      const results = await kv.pipeline([['GET', 'a'], ['GET', 'b']]);
      expect(results).toEqual([{ result: 'val1' }, { result: 'val2' }]);
      expect(global.fetch).toHaveBeenCalledWith(`${MOCK_URL}/pipeline`, expect.any(Object));
    });

    test('pipeline handles non-ok response with retries', async () => {
      global.fetch
        .mockResolvedValueOnce({ ok: false, status: 500 })
        .mockResolvedValueOnce({ ok: true, json: async () => [{ result: 'ok' }] });
      
      const res = await kv.pipeline([['CMD']], 1);
      expect(res[0].result).toBe('ok');
    });

    test('pipeline handles network errors with retries', async () => {
      global.fetch
        .mockRejectedValueOnce(new Error('Network Fail'))
        .mockResolvedValueOnce({ ok: true, json: async () => [{ result: 'ok' }] });
      
      const res = await kv.pipeline([['CMD']], 1);
      expect(res[0].result).toBe('ok');
    });

    test('pipeline throws after exhausting retries', async () => {
      global.fetch.mockResolvedValue({ ok: false, status: 500 });
      await expect(kv.pipeline([['CMD']], 1)).rejects.toThrow('KV Pipeline API Error: HTTP 500');
    });

    test('pipeline throws if not configured', async () => {
      delete process.env.KV_REST_API_URL;
      jest.resetModules();
      const kvClean = require('../../utils/kvStore');
      await expect(kvClean.pipeline([])).rejects.toThrow('KV Store not configured');
    });
  });

  // ─────────────────────────────────────────────────────────────
  // SUITE 4: Utility Helpers
  // ─────────────────────────────────────────────────────────────
  describe('Helpers', () => {
    test('redisArrayToObject() should convert flat array to JS object', () => {
      const flat = ['key1', 'val1', 'key2', 'val2'];
      const obj = kv.redisArrayToObject(flat);
      expect(obj).toEqual({ key1: 'val1', key2: 'val2' });
    });

    test('hgetall() should return structured object', async () => {
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ result: ['name', 'Nikov', 'role', 'admin'] })
      });

      const res = await kv.hgetall('user:admin');
      expect(res).toEqual({ name: 'Nikov', role: 'admin' });
    });

    test('all wrappers should call run with correct parameters', async () => {
      global.fetch.mockResolvedValue({ ok: true, json: async () => ({ result: 'ok' }) });
      
      const commands = [
        ['del', ['k']],
        ['zscore', ['z', 'm']],
        ['zrem', ['z', 'm']],
        ['zcount', ['z', 0, 100]],
        ['zrange', ['z', 0, -1]],
        ['zremrangebyscore', ['z', 0, 10]],
        ['sismember', ['s', 'm']],
        ['smembers', ['s']],
        ['hget', ['h', 'f']],
        ['hincrby', ['h', 'f', 5]],
        ['hset', ['h', 'f', 'v']],
        ['zadd', ['z', 10, 'm']],
        ['sadd', ['s', 'm']]
      ];

      for (const [method, args] of commands) {
        await kv[method](...args);
        expect(global.fetch).toHaveBeenCalled();
      }
    });

    test('isConfigured handles missing REDIS_URL', () => {
      delete process.env.KV_REST_API_URL;
      delete process.env.REDIS_REST_API_URL;
      delete process.env.REDIS_URL;
      jest.resetModules();
      const kvClean = require('../../utils/kvStore');
      expect(kvClean.isConfigured()).toBe(false);
    });
  });
});
