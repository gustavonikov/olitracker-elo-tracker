/**
 * @file discordNotifier.test.js
 * @description Unit tests for the Discord Webhook notifier utility.
 */

describe('discordNotifier — Discord Alert Utility', () => {
  let notifyCloudflareBlock;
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
      error: jest.fn()
    }));

    ({ notifyCloudflareBlock } = require('../../utils/discordNotifier'));
  });

  afterEach(() => {
    process.env = originalEnv;
    global.fetch = originalFetch;
  });

  test('sends a POST to the webhook URL with mention and player context', async () => {
    process.env.DISCORD_ALERT_WEBHOOK_URL = 'https://discord.com/api/webhooks/test/token';

    await notifyCloudflareBlock({
      username: 'RealNikov',
      reason: 'challenge-title',
      detail: 'Just a moment...'
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);

    const [calledUrl, calledOptions] = mockFetch.mock.calls[0];
    expect(calledUrl).toBe('https://discord.com/api/webhooks/test/token');
    expect(calledOptions.method).toBe('POST');

    const body = JSON.parse(calledOptions.body);
    expect(body.content).toContain('<@338942517917515780>');
    expect(body.content).toContain('RealNikov');
    expect(body.content).toContain('challenge-title');
    expect(body.content).toContain('Just a moment...');
  });

  test('skips silently when DISCORD_ALERT_WEBHOOK_URL is not set', async () => {
    delete process.env.DISCORD_ALERT_WEBHOOK_URL;

    await notifyCloudflareBlock({ username: 'RealNikov', reason: 'redirect' });

    expect(mockFetch).not.toHaveBeenCalled();
  });

  test('fails silently when fetch throws (never re-throws)', async () => {
    process.env.DISCORD_ALERT_WEBHOOK_URL = 'https://discord.com/api/webhooks/test/token';
    mockFetch.mockRejectedValueOnce(new Error('Network failure'));

    await expect(
      notifyCloudflareBlock({ username: 'RealNikov', reason: 'access-denied' })
    ).resolves.toBeUndefined();
  });

  test('omits detail line when detail is not provided', async () => {
    process.env.DISCORD_ALERT_WEBHOOK_URL = 'https://discord.com/api/webhooks/test/token';

    await notifyCloudflareBlock({ username: 'RealNikov', reason: 'redirect' });

    const body = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(body.content).not.toContain('**Detail:**');
  });
});
