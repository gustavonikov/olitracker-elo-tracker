/**
 * @jest-environment jsdom
 */

describe('Frontend API Client (api.js)', () => {
  let originalFetch;
  let redirectCaptured = null;
  let reasonCaptured = null;

  beforeEach(() => {
    jest.resetModules();
    
    // Mock fetch
    originalFetch = global.fetch;
    global.fetch = jest.fn();

    // Mock NavigationService
    window.NavigationService = {
      redirectToLogin: jest.fn((r, rs) => {
        redirectCaptured = r;
        reasonCaptured = rs;
      }),
      getSearch: () => '',
      getPathname: () => '/tracker'
    };

    localStorage.clear();
    jest.useFakeTimers();
    require('../../public/js/api');
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.useRealTimers();
    redirectCaptured = null;
    reasonCaptured = null;
  });

  describe('fetchPlayerData()', () => {
    test('redirects to login on 401 Unauthorized', async () => {
      global.fetch.mockResolvedValue({
        status: 401,
        json: async () => ({ reason: 'expired' })
      });

      await window.fetchPlayerData('Nikov');
      
      expect(window.NavigationService.redirectToLogin).toHaveBeenCalled();
      expect(redirectCaptured).toContain(encodeURIComponent('/tracker'));
      expect(reasonCaptured).toContain('expired');
    });

    test('returns data on success', async () => {
      const mockData = { elo: 1234 };
      global.fetch.mockResolvedValue({
        ok: true,
        json: async () => mockData
      });

      const data = await window.fetchPlayerData('Nikov');
      expect(data).toEqual(mockData);
    });
  });

  describe('getTopPlayers()', () => {
    test('uses cached data if valid', async () => {
      const mockData = [{ username: 'Nikov', elo: 2000 }];
      localStorage.setItem('top_players_cache', JSON.stringify(mockData));
      localStorage.setItem('top_players_cache_time', Date.now().toString());

      const data = await window.getTopPlayers();
      expect(data).toEqual(mockData);
    });

    test('fetches fresh data if cache is missing', async () => {
      const mockData = [{ username: 'Oli', elo: 3000 }];
      global.fetch.mockResolvedValue({
        ok: true,
        json: async () => mockData
      });

      const promise = window.getTopPlayers('test');
      await jest.advanceTimersByTimeAsync(1000);

      const data = await promise;
      expect(data).toEqual(mockData);
    });
  });
});
