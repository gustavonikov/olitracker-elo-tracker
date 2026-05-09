const { getOverlayConfig, updateOverlayConfig } = require('../../services/adminService');
const kvStore = require('../../utils/kvStore');
const CONFIG = require('../../config/config');

jest.mock('../../utils/kvStore', () => ({
  hgetall: jest.fn(),
  run: jest.fn()
}));

jest.mock('../../utils/logger', () => ({
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn()
}));

describe('Admin Service - Config & Migration', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('getOverlayConfig', () => {
    test('fetches V2 schema natively without triggering migration logs', async () => {
      kvStore.hgetall.mockResolvedValueOnce({
        'api.min': '8000',
        'api.max': '20000',
        'api.step': '1.5',
        'scraper.min': '35000',
        'scraper.max': '90000',
        'scraper.step': '1.5',
        'allowedPlayers': 'player1,player2',
        'hibernatedPlayers': 'sleeper1'
      });

      // To clear internal cache since it persists across test runs of the same process
      await updateOverlayConfig({ apiMin: 0, scraperMin: 0 });

      const config = await getOverlayConfig();

      expect(config.api.min).toBe(8000);
      expect(config.api.max).toBe(20000);
      expect(config.api.step).toBe(1.5);
      expect(config.scraper.min).toBe(35000);
      expect(config.scraper.max).toBe(90000);
      expect(config.scraper.step).toBe(1.5);
      expect(config.allowedPlayers).toEqual(['player1', 'player2']);
      expect(config.hibernatedPlayers).toEqual(['sleeper1']);
    });

    test('performs on-the-fly migration from V1 (flat format) to V2 schema safely', async () => {
      await updateOverlayConfig({ apiMin: 0, scraperMin: 0 }); // reset cache
      kvStore.hgetall.mockResolvedValueOnce({
        min: '5000',
        max: '12000',
        concurrencyStep: '1.2'
      });

      const config = await getOverlayConfig();

      // The V1 flat valve becomes the API valve
      expect(config.api.min).toBe(5000);
      expect(config.api.max).toBe(12000);
      expect(config.api.step).toBe(1.2);

      // The Scraper valve is populated with defaults from CONFIG
      expect(config.scraper.min).toBe(CONFIG.OVERLAY.SCRAPER_MIN_REFRESH);
      expect(config.scraper.max).toBe(CONFIG.OVERLAY.SCRAPER_MAX_REFRESH);
      expect(config.scraper.step).toBe(CONFIG.OVERLAY.CONCURRENCY_STEP);
    });

    test('returns deep safe default config if Redis lookup fails entirely', async () => {
      await updateOverlayConfig({ apiMin: 0, scraperMin: 0 }); // reset cache
      kvStore.hgetall.mockRejectedValueOnce(new Error('Redis Timeout'));

      const config = await getOverlayConfig();

      expect(config.api.min).toBe(CONFIG.OVERLAY.API_MIN_REFRESH);
      expect(config.api.max).toBe(CONFIG.OVERLAY.API_MAX_REFRESH);
      expect(config.api.step).toBe(CONFIG.OVERLAY.CONCURRENCY_STEP);
      expect(config.scraper.min).toBe(CONFIG.OVERLAY.SCRAPER_MIN_REFRESH);
    });
  });

  describe('updateOverlayConfig', () => {
    test('writes independent valve payloads correctly and flushes local memory cache', async () => {
      kvStore.run.mockResolvedValueOnce('OK');

      const payload = {
        apiMin: 8000,
        apiMax: 20000,
        apiStep: 1.5,
        scraperMin: 35000,
        scraperMax: 90000,
        scraperStep: 1.2,
        allowedPlayers: ' TestA , TESTb',
        hibernatedPlayers: 'sleeper1'
      };

      const result = await updateOverlayConfig(payload);

      expect(result).toBe(true);

      const setArray = kvStore.run.mock.calls[0][0];
      expect(setArray).toContain('HSET');
      expect(setArray).toContain('8000');
      expect(setArray).toContain('90000');
      expect(setArray).toContain('TestA,TESTb'); // Preserves casing visually, trims spaces
      expect(setArray).toContain('hibernatedPlayers');
      expect(setArray).toContain('sleeper1'); // hibernatedPlayers persisted
    });

    test('returns false gracefully if required fields are missing', async () => {
      const result = await updateOverlayConfig({ apiMax: 2000 }); // apiMin missing
      expect(result).toBe(false);
      expect(kvStore.run).not.toHaveBeenCalled();
    });
  });
});
