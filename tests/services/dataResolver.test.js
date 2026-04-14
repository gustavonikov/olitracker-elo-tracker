/**
 * DataResolver — Strategy Orchestrator Tests (V4.1 — Oli API Edition)
 *
 * Tests the two-path Strategy Pattern in services/dataResolver/index.js:
 *   1. PRIMARY: Oli Tracker JSON API (apiClient)
 *   2. FALLBACK: HTML Scraper (fetcher + parser + transformer)
 *
 * All sub-modules are mocked at the module level.
 * Internal strategy decisions are verified via the _usedFallback flag.
 */

jest.mock('../../services/dataResolver/apiClient');
jest.mock('../../services/dataResolver/apiResolver');
jest.mock('../../services/dataResolver/scraperFetcher');
jest.mock('../../services/dataResolver/scraperParser');
jest.mock('../../services/dataResolver/scraperTransformer');
jest.mock('../../services/dataResolver/apiAdapter');
jest.mock('../../utils/kvStore');
jest.mock('../../services/statsService');
jest.mock('../../services/userService');

const scraper       = require('../../services/dataResolver');
const apiClient     = require('../../services/dataResolver/apiClient');
const apiResolver   = require('../../services/dataResolver/apiResolver');
const fetcher       = require('../../services/dataResolver/scraperFetcher');
const parser        = require('../../services/dataResolver/scraperParser');
const transformer   = require('../../services/dataResolver/scraperTransformer');
const apiAdapter    = require('../../services/dataResolver/apiAdapter');
const statsService  = require('../../services/statsService');
const UserService   = require('../../services/userService');

// --- Shared mock DTOs ---
const MOCK_API_PAYLOAD = { data: 'api-stats' };
const MOCK_ADAPTED     = { rawBuckets: [], username: 'RealNikov' };
const MOCK_TRANSFORMED = { username: 'RealNikov', days: [{ currentElo: 1200, entries: [] }] };
const MOCK_HTML_STATE  = { html: '<html>mock</html>', finalUrl: 'https://olitracker.com/stats/RealNikov' };
const MOCK_PARSED      = { rawBuckets: [] };

describe('Scraper — Strategy Orchestrator (fetchPlayerData)', () => {
  beforeEach(() => {
    jest.clearAllMocks();

    // Default: no pre-seeded epicId in auth:users (anonymous player)
    UserService.getEpicIdByPlayerName.mockResolvedValue(null);

    // Default: statsService.recordDataFetch is a no-op
    statsService.recordDataFetch.mockResolvedValue(undefined);

    // Default: transformer returns the mock DTO
    transformer.transformPlayerData.mockReturnValue(MOCK_TRANSFORMED);
  });

  // ─── Strategy 1: API path succeeds ──────────────────────────────────────

  test('uses API path when epicId is resolvable and API succeeds (_usedFallback=false)', async () => {
    apiResolver.fetchEpicId.mockResolvedValue('epic-123');
    apiClient.fetchPlayerStats.mockResolvedValue(MOCK_API_PAYLOAD);
    apiAdapter.adaptToDayBuckets.mockReturnValue(MOCK_ADAPTED);

    const result = await scraper.fetchPlayerData('RealNikov', 'web');

    expect(apiClient.fetchPlayerStats).toHaveBeenCalledWith('epic-123');
    expect(result._usedFallback).toBe(false);
    expect(result._epicId).toBe('epic-123');
    expect(result.username).toBe('RealNikov');
  });

  test('uses pre-seeded epicId from auth:users when available (skips apiResolver)', async () => {
    UserService.getEpicIdByPlayerName.mockResolvedValue('seeded-999');
    apiClient.fetchPlayerStats.mockResolvedValue(MOCK_API_PAYLOAD);
    apiAdapter.adaptToDayBuckets.mockReturnValue(MOCK_ADAPTED);

    const result = await scraper.fetchPlayerData('registeredplayer', 'overlay');

    expect(apiResolver.fetchEpicId).not.toHaveBeenCalled();
    expect(apiClient.fetchPlayerStats).toHaveBeenCalledWith('seeded-999');
    expect(result._epicId).toBe('seeded-999');
  });

  // ─── Strategy 2: API fails with 429 → silent scraper fallback ───────────

  test('falls back to scraper on 429 and sets _usedFallback=true', async () => {
    apiResolver.fetchEpicId.mockResolvedValue('epic-123');
    const apiError = new Error('Rate Limited'); apiError.status = 429;
    apiClient.fetchPlayerStats.mockRejectedValue(apiError);

    fetcher.fetchPlayerPage.mockResolvedValue(MOCK_HTML_STATE);
    parser.parsePlayerPage.mockReturnValue(MOCK_PARSED);

    const result = await scraper.fetchPlayerData('RealNikov', 'overlay');

    expect(fetcher.fetchPlayerPage).toHaveBeenCalledWith('RealNikov');
    expect(result._usedFallback).toBe(true);
  });

  test('falls back to scraper on 503 (server error) and sets _usedFallback=true', async () => {
    apiResolver.fetchEpicId.mockResolvedValue('epic-123');
    const apiError = new Error('Service Unavailable'); apiError.status = 503;
    apiClient.fetchPlayerStats.mockRejectedValue(apiError);

    fetcher.fetchPlayerPage.mockResolvedValue(MOCK_HTML_STATE);
    parser.parsePlayerPage.mockReturnValue(MOCK_PARSED);

    const result = await scraper.fetchPlayerData('RealNikov', 'web');

    expect(result._usedFallback).toBe(true);
  });

  // ─── Strategy 3: epicId search fails → immediate scraper fallback ────────

  test('routes directly to scraper when epicId search fails (404)', async () => {
    const searchError = new Error('Not Found'); searchError.status = 404;
    apiResolver.fetchEpicId.mockRejectedValue(searchError);

    fetcher.fetchPlayerPage.mockResolvedValue(MOCK_HTML_STATE);
    parser.parsePlayerPage.mockReturnValue(MOCK_PARSED);

    const result = await scraper.fetchPlayerData('UnknownPlayer', 'web');

    expect(apiClient.fetchPlayerStats).not.toHaveBeenCalled();
    expect(result._usedFallback).toBe(true);
  });

  // ─── Strategy 4: Non-retriable API error → rethrow ──────────────────────

  test('throws AppError on non-retriable API errors (400) without scraper fallback', async () => {
    apiResolver.fetchEpicId.mockResolvedValue('epic-123');
    const apiError = new Error('Bad Request'); apiError.status = 400;
    apiClient.fetchPlayerStats.mockRejectedValue(apiError);

    await expect(scraper.fetchPlayerData('RealNikov', 'web')).rejects.toThrow();
    expect(fetcher.fetchPlayerPage).not.toHaveBeenCalled();
  });

  // ─── Strategy 5: Both API (429) AND scraper fail → throws AppError ──────────

  test('throws AppError when API fails (429) AND scraper also fails (both paths down)', async () => {
    apiResolver.fetchEpicId.mockResolvedValue('epic-123');
    const apiError = new Error('Rate Limited'); apiError.status = 429;
    apiClient.fetchPlayerStats.mockRejectedValue(apiError);

    fetcher.fetchPlayerPage.mockRejectedValue(new Error('Cloudflare Block'));

    await expect(scraper.fetchPlayerData('RealNikov', 'overlay')).rejects.toThrow();
  });

  // ─── Strategy 6: UUID Fast-Path (epicId passed directly) ─────────────────

  test('[UUID Fast-Path] skips resolver and auth:users when 32-char epicId is passed', async () => {
    const epicId = 'b897818f564847dfa3af3a2d07a123ca';
    apiClient.fetchPlayerStats.mockResolvedValue(MOCK_API_PAYLOAD);
    apiAdapter.adaptToDayBuckets.mockReturnValue(MOCK_ADAPTED);

    const result = await scraper.fetchPlayerData(epicId, 'overlay');

    // Should NOT try to resolve via UserService or apiResolver
    expect(UserService.getEpicIdByPlayerName).not.toHaveBeenCalled();
    expect(apiResolver.fetchEpicId).not.toHaveBeenCalled();

    // Should call Stats API directly with the epicId
    expect(apiClient.fetchPlayerStats).toHaveBeenCalledWith(epicId);
    expect(result._usedFallback).toBe(false);
  });

  test('[UUID Fast-Path] throws 503 when API fails — no scraper fallback without username', async () => {
    const epicId = 'b897818f564847dfa3af3a2d07a123ca';
    const apiError = new Error('Service Unavailable'); apiError.status = 503;
    apiClient.fetchPlayerStats.mockRejectedValue(apiError);

    await expect(scraper.fetchPlayerData(epicId, 'overlay')).rejects.toThrow();

    // Scraper should NOT be attempted (no username available for HTML scraping)
    expect(fetcher.fetchPlayerPage).not.toHaveBeenCalled();
  });
});


// ─── scrapeTopPlayers (unchanged, HTML-only path) ───────────────────────────

describe('Scraper — scrapeTopPlayers (leaderboard)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    statsService.recordDataFetch.mockResolvedValue(undefined);
  });

  test('parses leaderboard rows and returns player array', async () => {
    fetcher.fetchLeaderboardPage.mockResolvedValue({ html: '<html>mock</html>' });
    parser.parseLeaderboardPage.mockReturnValue([
      { rank: 1, name: 'RealNikov', elo: 45000 }
    ]);

    const players = await scraper.scrapeTopPlayers('cron');

    expect(players[0]).toEqual({ rank: 1, name: 'RealNikov', elo: 45000 });
    expect(statsService.recordDataFetch).toHaveBeenCalledWith('cron', 'leaderboard', null, 'scraper');
  });

  test('propagates errors from fetcher', async () => {
    fetcher.fetchLeaderboardPage.mockRejectedValue(new Error('Network Timeout'));
    await expect(scraper.scrapeTopPlayers()).rejects.toThrow('Network Timeout');
  });
});
