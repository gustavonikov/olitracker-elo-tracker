/**
 * @file scraperFetcher.test.js
 * @description Unit tests for ScraperFetcher — HTTP requests, manual retries, and bot detection.
 */

const scraperFetcher = require('../../services/dataResolver/scraperFetcher');
const Utils = require('../../utils/utils');

// Mock dependencies
jest.mock('../../utils/logger', () => ({
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn()
}));
jest.mock('../../utils/utils', () => ({
  sleep: jest.fn().mockResolvedValue()
}));

describe('scraperFetcher — HTTP Requests & Bot Detection', () => {
  let mockGot;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();

    // Create a mock gotScraping instance
    mockGot = jest.fn();
    // Inject it into the service
    scraperFetcher.__injectMockInstance(mockGot);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  // ─────────────────────────────────────────────────────────────
  // SUITE 1: fetchPlayerPage
  // ─────────────────────────────────────────────────────────────
  describe('fetchPlayerPage', () => {
    const username = 'RealNikov';

    test('successfully fetches HTML on first attempt', async () => {
      mockGot.mockResolvedValueOnce({
        url: 'https://olitracker.com/stats/RealNikov/',
        body: '<html><title>RealNikov Stats</title><body>Data</body></html>',
        statusCode: 200,
        headers: {}
      });

      const result = await scraperFetcher.fetchPlayerPage(username);

      expect(result.html).toContain('RealNikov Stats');
      expect(mockGot).toHaveBeenCalledTimes(1);
    });

    test('retries on failure and succeeds on 3rd attempt', async () => {
      mockGot
        .mockRejectedValueOnce(new Error('Timeout'))
        .mockRejectedValueOnce(new Error('Network Error'))
        .mockResolvedValueOnce({
          url: 'https://olitracker.com/stats/RealNikov/',
          body: '<html><title>Success</title></html>',
          headers: {}
        });

      // We need to handle the async nature of the loop + await Utils.sleep
      const fetchPromise = scraperFetcher.fetchPlayerPage(username);

      // Advance timers for first retry
      await jest.runAllTimersAsync();

      const result = await fetchPromise;

      expect(result.html).toContain('Success');
      expect(mockGot).toHaveBeenCalledTimes(3);
      expect(Utils.sleep).toHaveBeenCalledTimes(2);
    });

    test('throws 403 when redirected to a non-stats page (IP block/NotFound)', async () => {
      mockGot.mockResolvedValueOnce({
        url: 'https://olitracker.com/login', // Redirected!
        body: '<html>Redirected</html>',
        headers: {}
      });

      await expect(scraperFetcher.fetchPlayerPage(username))
        .rejects.toThrow(/Account "RealNikov" not found or request blocked/);
    });

    test('detects Cloudflare challenge in title', async () => {
      mockGot.mockResolvedValueOnce({
        url: 'https://olitracker.com/stats/RealNikov/',
        body: '<html><title>Just a moment...</title></html>',
        headers: {}
      });

      await expect(scraperFetcher.fetchPlayerPage(username))
        .rejects.toThrow('Cloudflare challenge detected.');
    });

    test('detects Cloudflare verification strings in body', async () => {
      mockGot.mockResolvedValueOnce({
        url: 'https://olitracker.com/stats/RealNikov/',
        body: '<html><body>Checking your browser before accessing...</body></html>',
        headers: {}
      });

      await expect(scraperFetcher.fetchPlayerPage(username))
        .rejects.toThrow('Anti-bot challenge detected.');
    });
    
    test('returns null cookies if response.headers is missing', async () => {
      mockGot.mockResolvedValueOnce({
        url: 'https://olitracker.com/stats/RealNikov/',
        body: '<html><title>Success</title></html>'
        // headers is explicitly missing
      });

      const result = await scraperFetcher.fetchPlayerPage(username);
      expect(result.cookies).toBeNull();
    });
  });

  // ─────────────────────────────────────────────────────────────
  // SUITE 2: fetchLeaderboardPage
  // ─────────────────────────────────────────────────────────────
  describe('fetchLeaderboardPage', () => {
    test('successfully fetches leaderboard HTML', async () => {
      mockGot.mockResolvedValueOnce({
        body: '<table><tr><td>Player</td></tr></table>'
      });

      const result = await scraperFetcher.fetchLeaderboardPage();
      expect(result.html).toContain('Player');
    });

    test('throws error if response body is empty', async () => {
      mockGot.mockResolvedValueOnce({ body: '' });

      await expect(scraperFetcher.fetchLeaderboardPage())
        .rejects.toThrow('Empty response from leaderboard page');
    });
  });
});
