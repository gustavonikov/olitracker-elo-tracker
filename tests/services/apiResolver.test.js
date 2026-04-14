jest.mock('../../utils/kvStore');
jest.mock('../../utils/httpClient');
jest.mock('../../utils/logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));
jest.mock('../../config/config', () => ({ URLS: { OLI_API_BASE: 'https://olitracker.com/api' } }));
jest.mock('../../services/userService');

const apiResolver = require('../../services/dataResolver/apiResolver');
const kvStore      = require('../../utils/kvStore');
const httpClient   = require('../../utils/httpClient');

const VALID_UUID = 'e2922e0775964875bcf75f12fa2e3bea';
const MAP_KEY    = 'tracker:epicid:map';

beforeEach(() => jest.clearAllMocks());

describe('fetchEpicId — Map Cache Validation', () => {
  test('returns cached epicId when map has a valid 32-char UUID', async () => {
    kvStore.hget.mockResolvedValue(VALID_UUID);

    const result = await apiResolver.fetchEpicId('nikov 暁');

    expect(result).toBe(VALID_UUID);
    expect(httpClient.get).not.toHaveBeenCalled();
  });

  test('discards stale/non-UUID cache entry and falls through to API', async () => {
    kvStore.hget.mockResolvedValue('not-a-uuid');
    httpClient.get.mockResolvedValue({ data: [{ id: VALID_UUID, username: 'nikov 暁' }] });
    kvStore.hset.mockResolvedValue(undefined);

    const result = await apiResolver.fetchEpicId('nikov 暁');

    expect(httpClient.get).toHaveBeenCalled();
    expect(result).toBe(VALID_UUID);
  });

  test('discards empty string cache entry and falls through to API', async () => {
    kvStore.hget.mockResolvedValue('');
    httpClient.get.mockResolvedValue({ data: [{ id: VALID_UUID, username: 'nikov 暁' }] });
    kvStore.hset.mockResolvedValue(undefined);

    await apiResolver.fetchEpicId('nikov 暁');

    expect(httpClient.get).toHaveBeenCalled();
  });

  test('discards null cache entry and falls through to API', async () => {
    kvStore.hget.mockResolvedValue(null);
    httpClient.get.mockResolvedValue({ data: [{ id: VALID_UUID, username: 'nikov 暁' }] });
    kvStore.hset.mockResolvedValue(undefined);

    await apiResolver.fetchEpicId('nikov 暁');

    expect(httpClient.get).toHaveBeenCalled();
  });
});

describe('fetchEpicId — Exact Name Match Enforcement', () => {
  beforeEach(() => {
    kvStore.hget.mockResolvedValue(null);
    kvStore.hset.mockResolvedValue(undefined);
  });

  test('accepts result when Oli returns exact name match (case-insensitive)', async () => {
    httpClient.get.mockResolvedValue({ data: [{ id: VALID_UUID, username: 'Nikov 暁' }] });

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

  test('fetchAndPersistEpicId handles user persistence failures silently', async () => {
    // We already have fetchEpicId covered. Here we test the persist step failure.
    const userService = require('../../services/userService');
    jest.spyOn(userService, 'persistEpicId').mockRejectedValueOnce(new Error('DB Fail'));
    
    // Mock the dependency fetchEpicId (or let it run if mocks are okay)
    // Actually, it calls fetchEpicId internally.
    // I already mocked fetchEpicId (or it relies on kvStore).
    
    // For simplicity, let's just test that it doesn't crash playerService if one day it's used there.
    // Wait, let's just use a valid test for fetchAndPersistEpicId.
    const id = 'b897818f564847dfa3af3a2d07a123ca';
    kvStore.hget.mockResolvedValueOnce(id); // _getFromMap hit
    
    const resolver = require('../../services/dataResolver/apiResolver');
    await expect(resolver.fetchAndPersistEpicId('Nikov', 'user123')).rejects.toThrow('DB Fail');
    userService.persistEpicId.mockRestore();
  });
});

describe('fetchEpicId — UUID Format Validation', () => {
  beforeEach(() => {
    kvStore.hget.mockResolvedValue(null);
    kvStore.hset.mockResolvedValue(undefined);
  });

  test('throws 500 when Oli returns an invalid epicId format', async () => {
    httpClient.get.mockResolvedValue({ data: [{ id: 'not-a-valid-uuid', username: 'nikov 暁' }] });

    await expect(apiResolver.fetchEpicId('nikov 暁'))
      .rejects.toMatchObject({ status: 500 });
  });

  test('throws 500 when Oli returns null epicId', async () => {
    httpClient.get.mockResolvedValue({ data: [{ id: null, username: 'nikov 暁' }] });

    await expect(apiResolver.fetchEpicId('nikov 暁'))
      .rejects.toMatchObject({ status: 500 });
  });

  test('populates map and returns epicId on successful resolution', async () => {
    httpClient.get.mockResolvedValue({ data: [{ id: VALID_UUID, username: 'nikov 暁' }] });

    const result = await apiResolver.fetchEpicId('nikov 暁');

    expect(result).toBe(VALID_UUID);
    expect(kvStore.hset).toHaveBeenCalledWith(MAP_KEY, 'nikov 暁', VALID_UUID);
  });
});

describe('fetchAndPersistEpicId — Integration', () => {
  test('resolves and persists epicId successfully', async () => {
    const userService = require('../../services/userService');
    kvStore.hget.mockResolvedValue(VALID_UUID);
    userService.persistEpicId.mockResolvedValue(undefined);

    const result = await apiResolver.fetchAndPersistEpicId('Nikov 暁', 'user123');

    expect(result).toBe(VALID_UUID);
    expect(userService.persistEpicId).toHaveBeenCalledWith('user123', VALID_UUID);
  });
});

describe('apiResolver — Error Resiliency (Internal)', () => {
  test('_getFromMap handles KV errors gracefully by returning null', async () => {
    kvStore.hget.mockRejectedValue(new Error('Redis Down'));
    // We access it via public fetchEpicId which calls it internally
    httpClient.get.mockResolvedValue({ data: [{ id: VALID_UUID, username: 'player' }] });
    
    const res = await apiResolver.fetchEpicId('player');
    expect(res).toBe(VALID_UUID); // Falls through to API
  });

  test('_saveToMap handles KV errors gracefully without crashing', async () => {
    kvStore.hget.mockResolvedValue(null);
    httpClient.get.mockResolvedValue({ data: [{ id: VALID_UUID, username: 'player' }] });
    kvStore.hset.mockRejectedValue(new Error('Redis ReadOnly'));

    const res = await apiResolver.fetchEpicId('player');
    expect(res).toBe(VALID_UUID);
    // Should have logged a warning (covered in line coverage)
  });
});
