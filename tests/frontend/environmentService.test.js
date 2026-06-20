/**
 * @jest-environment jsdom
 */

describe('EnvironmentService', () => {
  let originalUserAgent;
  let _originalLocation;

  beforeEach(() => {
    jest.resetModules();
    originalUserAgent = navigator.userAgent;
    _originalLocation = window.location;

    // Clear mocks
    delete window.obsstudio;
    delete window.ttwebview;
    global.fetch = jest.fn(() => Promise.resolve({ ok: true }));

    require('../../public/js/services/environmentService');
  });

  afterEach(() => {
    Object.defineProperty(navigator, 'userAgent', { value: originalUserAgent, configurable: true });
  });

  test('isOBS identifies OBS via window object', () => {
    window.obsstudio = {};
    expect(window.EnvironmentService.isOBS()).toBe(true);
  });

  test('isOBS identifies OBS via UserAgent', () => {
    Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 OBS/29.1', configurable: true });
    expect(window.EnvironmentService.isOBS()).toBe(true);
  });

  test('isStreamlabs identifies via UserAgent', () => {
    Object.defineProperty(navigator, 'userAgent', { value: 'Streamlabs/1.5.0', configurable: true });
    expect(window.EnvironmentService.isStreamlabs()).toBe(true);
  });

  test('isStreamlabs identifies via SLD signature (Streamlabs Desktop)', () => {
    Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (Windows NT 6.2; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/103.0.5060.134 OBS/30.2.3 SLD Safari/537.36', configurable: true });
    expect(window.EnvironmentService.isStreamlabs()).toBe(true);
  });

  test('isTikTokStudio identifies via ttwebview', () => {
    window.ttwebview = {};
    expect(window.EnvironmentService.isTikTokStudio()).toBe(true);
  });

  test('isBot identifies via webdriver', () => {
    Object.defineProperty(navigator, 'webdriver', { value: true, configurable: true });
    expect(window.EnvironmentService.isBot()).toBe(true);
  });

  test('isStreamingEnv returns true if any streaming platform is detected', () => {
    window.obsstudio = {};
    expect(window.EnvironmentService.isStreamingEnv()).toBe(true);
  });

  test('isStreamingEnv respects platform params in chromeless windows', () => {
    Object.defineProperty(window, 'outerHeight', { value: 600, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 600, configurable: true });

    // Test with platform=twitch
    window.NavigationService = { getSearch: () => '?platform=twitch' };

    expect(window.EnvironmentService.isStreamingEnv()).toBe(true);
  });

  test('isStreamingEnv recognizes platform=youtube in chromeless windows', () => {
    Object.defineProperty(window, 'outerHeight', { value: 600, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 600, configurable: true });

    window.NavigationService = { getSearch: () => '?platform=youtube' };

    expect(window.EnvironmentService.isStreamingEnv()).toBe(true);
  });

  test('sendRemoteLog sends POST request with payload', async () => {
    window.NavigationService = { getSearch: () => '?id=nikov&platform=test' };

    await window.EnvironmentService.sendRemoteLog('INFO', 'Test msg', { extra: 1 });

    expect(global.fetch).toHaveBeenCalledWith('/api/telemetry/log', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({
        level: 'INFO',
        message: 'Test msg',
        context: { extra: 1 },
        username: 'nikov',
        platform: 'test'
      }),
      keepalive: true
    }));
  });
});
