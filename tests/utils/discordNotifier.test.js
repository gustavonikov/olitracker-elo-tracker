/**
 * @file discordNotifier.test.js
 * @description Unit tests for the Discord Webhook notifier utility.
 */

describe('discordNotifier — Discord Alert Utility', () => {
  let notifyApiFailure;
  let mockFetch;
  let originalFetch;
  let originalEnv;

  beforeEach(() => {
    jest.resetModules();
    originalEnv = { ...process.env };
    originalFetch = global.fetch;

    mockFetch = jest.fn().mockResolvedValue({ ok: true });
    global.fetch = mockFetch;

    jest.mock('../../utils/logger', () => ({
      warn: jest.fn(),
      error: jest.fn(),
      debug: jest.fn()
    }));

    ({ notifyApiFailure } = require('../../utils/discordNotifier'));
  });

  afterEach(() => {
    process.env = originalEnv;
    global.fetch = originalFetch;
  });

  describe('notifyApiFailure', () => {
    test('sends an alert on API failure with status, step, and target', async () => {
      process.env.DISCORD_ALERT_WEBHOOK_URL = 'https://discord.com/api/webhooks/test/token';

      await notifyApiFailure({
        identifier: 'RealNikov',
        status: 500,
        step: 'stats',
        detail: 'Internal Server Error'
      });

      expect(mockFetch).toHaveBeenCalledTimes(1);
      const [, calledOptions] = mockFetch.mock.calls[0];
      const body = JSON.parse(calledOptions.body);
      expect(body.content).toContain('Oli Tracker API Error');
      expect(body.content).toContain('RealNikov');
      expect(body.content).toContain('stats');
      expect(body.content).toContain('500');
      expect(body.content).toContain('Internal Server Error');
    });

    test('throttles duplicate alerts within the cooldown window', async () => {
      process.env.DISCORD_ALERT_WEBHOOK_URL = 'https://discord.com/api/webhooks/test/token';

      await notifyApiFailure({
        identifier: 'ThrottledPlayer',
        status: 503,
        step: 'stats',
        detail: 'Service Unavailable'
      });

      await notifyApiFailure({
        identifier: 'ThrottledPlayer',
        status: 503,
        step: 'stats',
        detail: 'Service Unavailable'
      });

      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    test('skips silently when webhook URL is missing', async () => {
      delete process.env.DISCORD_ALERT_WEBHOOK_URL;

      await notifyApiFailure({
        identifier: 'Player',
        status: 500,
        step: 'stats'
      });

      expect(mockFetch).not.toHaveBeenCalled();
    });

    test('fails silently when fetch throws (never re-throws)', async () => {
      process.env.DISCORD_ALERT_WEBHOOK_URL = 'https://discord.com/api/webhooks/test/token';
      mockFetch.mockRejectedValueOnce(new Error('Network failure'));

      await expect(
        notifyApiFailure({ identifier: 'Player', status: 500, step: 'stats' })
      ).resolves.toBeUndefined();
    });
  });
});
