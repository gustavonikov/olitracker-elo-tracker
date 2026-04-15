/**
 * @jest-environment jsdom
 */

describe('OBS Overlay Logic (overlay.js)', () => {
  let originalFetch;

  beforeEach(() => {
    jest.resetModules();

    // Mock EnvironmentService and StorageService BEFORE requiring overlay.js
    window.EnvironmentService = {
      isStreamingEnv: jest.fn(() => true),
      isBot: jest.fn(() => false),
      sendRemoteLog: jest.fn()
    };
    window.StorageService = {
      getCache: jest.fn(() => null),
      saveCache: jest.fn()
    };
    window.NavigationService = {
      getSearch: jest.fn(() => '?id=test-epic-id&token=test-jwt'),
      getPathname: jest.fn(() => '/'),
      redirectToLogin: jest.fn()
    };

    // Mock fetch
    originalFetch = global.fetch;
    global.fetch = jest.fn();

    document.body.innerHTML = `
      <div id="overlay-industrial" class="hidden"></div>
      <div id="overlay-floating" class="hidden"></div>
    `;

    jest.useFakeTimers();

    require('../../public/js/utils');
    require('../../public/js/overlay');
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.useRealTimers();
    jest.clearAllMocks();
  });

  describe('Error States & Ghost Mode', () => {
    test('renderErrorState hides body in OBS environment', () => {
      window.obsstudio = { getStatus: jest.fn() };
      window.renderErrorState({ title: 'Forbidden', message: 'No access', hint: 'Check token', color: 'red' });
      expect(document.body.style.visibility).toBe('hidden');
      delete window.obsstudio;
    });

    test('fetchOverlayData handles 403 (Ghost Mode) by stopping loop', async () => {
      global.fetch.mockResolvedValue({
        status: 403,
        ok: false,
        json: async () => ({ action: 'relogin' })
      });

      const result = await window.fetchOverlayData();
      expect(result).toBeNull();
      expect(document.body.innerHTML).toContain('Session Expired');
    });

    test('fetchOverlayData handles 503 (Lockdown) by returning cooldown', async () => {
      global.fetch.mockResolvedValue({
        status: 503,
        ok: false,
        json: async () => ({ error: 'Lockdown', cooldown: 60000 })
      });

      const result = await window.fetchOverlayData();
      expect(result).toBe(60000);
      expect(document.body.innerHTML).toContain('SYSTEM THROTTLED');
    });

    test('fetchOverlayData handles 401 (Session Expired)', async () => {
      global.fetch.mockResolvedValue({
        status: 401,
        ok: false,
        json: async () => ({ reason: 'expired' })
      });

      const result = await window.fetchOverlayData();
      expect(result).toBeNull();
      expect(window.NavigationService.redirectToLogin).toHaveBeenCalled();
    });
  });

  describe('UI Rendering & Failsafes', () => {
    test('updateOverlay applies correct classes for ELO gain/loss', () => {
      const mockData = {
        username: 'Nikov',
        days: [{
          currentElo: 1200,
          rank: 'Gold #1',
          netChange: '+25',
          label: 'Today'
        }]
      };

      window.updateOverlay(mockData);
      const eloGain = document.querySelector('.o-elo-daily');
      expect(eloGain.textContent).toContain('+25');
      expect(eloGain.classList.contains('negative')).toBe(false);

      mockData.days[0].netChange = '-10';
      window.updateOverlay(mockData);
      expect(document.querySelector('.o-elo-daily').classList.contains('negative')).toBe(true);
    });
  });

  describe('Polling Loop Orchestrator', () => {
    test('runRefreshLoop schedules next poll after a successful fetch', async () => {
      global.fetch.mockResolvedValue({
        status: 200,
        ok: true,
        json: async () => ({
          username: 'testplayer',
          days: [{ currentElo: 1100, rank: 'Silver #1', netChange: '+10', label: 'Today' }],
          overlayConfig: { forceNextPoll: 60000, minPoll: 45000, maxPoll: 75000 }
        })
      });

      jest.clearAllTimers(); // clear the initial jitter timer from DOMContentLoaded
      await window.runRefreshLoop('initial_overlay_load');

      // If any unhandled error occurs inside runRefreshLoop (e.g., undeclared variable),
      // the finally block resets isRefreshing but no timer is scheduled.
      // getTimerCount() > 0 confirms the full cycle completed and the next poll was scheduled.
      expect(jest.getTimerCount()).toBeGreaterThan(0);
    });
  });
});
