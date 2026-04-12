/**
 * apiResolver — fetchEpicId Tests
 *
 * Tests the epicId resolution logic including:
 *   - Global map cache hit (valid UUID) / discard (stale/invalid)
 *   - Exact name match enforcement
 *   - UUID format validation
 *   - 404 on empty search results
 */

jest.mock('../utils/kvStore');
jest.mock('../utils/httpClient');
jest.mock('../utils/logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }));
jest.mock('../config/config', () => ({ URLS: { OLI_API_BASE: 'https://olitracker.com/api' } }));
jest.mock('../services/userService');

const apiResolver = require('../services/scraper/apiResolver');
const kvStore      = require('../utils/kvStore');
const httpClient   = require('../utils/httpClient');

const VALID_UUID   = 'e2922e0775964875bcf75f12fa2e3bea';
const MAP_KEY      = 'tracker:epicid:map';

beforeEach(() => jest.clearAllMocks());

// ─── _getFromMap (via fetchEpicId cache path) ────────────────────────────────

describe('fetchEpicId — Map Cache Validation', () => {
  test('returns cached epicId when map has a valid 32-char UUID', async () => {
    kvStore.hget.mockResolvedValue(VALID_UUID);

    const result = await apiResolver.fetchEpicId('nikov 暁');

    expect(result).toBe(VALID_UUID);
    expect(httpClient.get).not.toHaveBeenCalled();
  });

  test('discards stale/non-UUID cache entry and falls through to API', async () => {
    kvStore.hget.mockResolvedValue('not-a-uuid'); // stale, malformed
    httpClient.get.mockResolvedValue({
      data: [{ id: VALID_UUID, username: 'nikov 暁' }]
    });
    kvStore.hset.mockResolvedValue(undefined);

    const result = await apiResolver.fetchEpicId('nikov 暁');

    expect(httpClient.get).toHaveBeenCalled();
    expect(result).toBe(VALID_UUID);
  });

  test('discards empty string cache entry and falls through to API', async () => {
    kvStore.hget.mockResolvedValue('');
    httpClient.get.mockResolvedValue({
      data: [{ id: VALID_UUID, username: 'nikov 暁' }]
    });
    kvStore.hset.mockResolvedValue(undefined);

    await apiResolver.fetchEpicId('nikov 暁');

    expect(httpClient.get).toHaveBeenCalled();
  });

  test('discards null cache entry and falls through to API', async () => {
    kvStore.hget.mockResolvedValue(null);
    httpClient.get.mockResolvedValue({
      data: [{ id: VALID_UUID, username: 'nikov 暁' }]
    });
    kvStore.hset.mockResolvedValue(undefined);

    await apiResolver.fetchEpicId('nikov 暁');

    expect(httpClient.get).toHaveBeenCalled();
  });
});

// ─── Exact Name Match ────────────────────────────────────────────────────────

describe('fetchEpicId — Exact Name Match Enforcement', () => {
  beforeEach(() => {
    kvStore.hget.mockResolvedValue(null); // no cache
    kvStore.hset.mockResolvedValue(undefined);
  });

  test('accepts result when Oli returns exact name match (case-insensitive)', async () => {
    httpClient.get.mockResolvedValue({
      data: [{ id: VALID_UUID, username: 'Nikov 暁' }] // different casing — acceptable
    });

    const result = await apiResolver.fetchEpicId('nikov 暁');

    expect(result).toBe(VALID_UUID);
  });

  test('throws 404 when Oli returns a different player (fuzzy match)', async () => {
    httpClient.get.mockResolvedValue({
      data: [{ id: 'aaaabbbbccccddddeeeeffffaaaabbbb', username: 'dummy_boy' }]
    });

    await expect(apiResolver.fetchEpicId('nikov 暁'))
      .rejects.toMatchObject({ status: 404 });
  });

  test('throws 404 when Oli returns empty array', async () => {
    httpClient.get.mockResolvedValue({ data: [] });

    await expect(apiResolver.fetchEpicId('unknownplayer'))
      .rejects.toMatchObject({ status: 404 });
  });
});

// ─── UUID Format Validation ──────────────────────────────────────────────────

describe('fetchEpicId — UUID Format Validation', () => {
  beforeEach(() => {
    kvStore.hget.mockResolvedValue(null);
    kvStore.hset.mockResolvedValue(undefined);
  });

  test('throws 500 when Oli returns an invalid epicId format', async () => {
    httpClient.get.mockResolvedValue({
      data: [{ id: 'not-a-valid-uuid', username: 'nikov 暁' }]
    });

    await expect(apiResolver.fetchEpicId('nikov 暁'))
      .rejects.toMatchObject({ status: 500 });
  });

  test('throws 500 when Oli returns null epicId', async () => {
    httpClient.get.mockResolvedValue({
      data: [{ id: null, username: 'nikov 暁' }]
    });

    await expect(apiResolver.fetchEpicId('nikov 暁'))
      .rejects.toMatchObject({ status: 500 });
  });

  test('populates map and returns epicId on successful resolution', async () => {
    httpClient.get.mockResolvedValue({
      data: [{ id: VALID_UUID, username: 'nikov 暁' }]
    });

    const result = await apiResolver.fetchEpicId('nikov 暁');

    expect(result).toBe(VALID_UUID);
    expect(kvStore.hset).toHaveBeenCalledWith(MAP_KEY, 'nikov 暁', VALID_UUID);
  });
});
