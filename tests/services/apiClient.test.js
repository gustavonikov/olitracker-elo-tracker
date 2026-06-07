/**
 * @file apiClient.test.js
 * @description Unit tests for fetchPlayerStats — official Oli Tracker API adapter.
 */

const { fetchPlayerStats } = require('../../services/dataResolver/apiClient');
const httpClient = require('../../utils/httpClient');

jest.mock('../../utils/httpClient');
jest.mock('../../utils/logger', () => ({
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
  debug: jest.fn()
}));

describe('ApiClient — Official Stats Retrieval', () => {
  const MOCK_EPIC_ID = 'b897818f564847dfa3af3a2d07a123ca';

  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('successfully fetches data from the API', async () => {
    const mockResponse = { data: { success: true, stats: {} } };
    httpClient.get.mockResolvedValueOnce(mockResponse);

    const data = await fetchPlayerStats(MOCK_EPIC_ID, 'overlay');

    expect(httpClient.get).toHaveBeenCalledWith(
      expect.stringContaining(MOCK_EPIC_ID),
      expect.objectContaining({ timeout: 8000 })
    );
    expect(data.success).toBe(true);
  });

  test('throws normalized error on HTTP failure', async () => {
    const error = new Error('HTTP 404');
    error.status = 404;
    httpClient.get.mockRejectedValueOnce(error);

    await expect(fetchPlayerStats(MOCK_EPIC_ID)).rejects.toThrow('HTTP 404');
  });

  test('replaces message with user-friendly text when Oli returns 400 with season-update body', async () => {
    const error = new Error('HTTP 400: Bad Request');
    error.status = 400;
    error.body = JSON.stringify({ error: 'api is updating for new fortnite season' });
    httpClient.get.mockRejectedValueOnce(error);

    const rejection = fetchPlayerStats(MOCK_EPIC_ID);
    await expect(rejection).rejects.toMatchObject({
      status: 400,
      message: 'Oli Tracker is updating for a new Fortnite season. Try again in a few minutes.'
    });
  });

  test('preserves original message on 400 with non-maintenance body', async () => {
    const error = new Error('HTTP 400: Bad Request');
    error.status = 400;
    error.body = JSON.stringify({ error: 'invalid epic id format' });
    httpClient.get.mockRejectedValueOnce(error);

    await expect(fetchPlayerStats(MOCK_EPIC_ID)).rejects.toThrow('HTTP 400: Bad Request');
  });

  test('respects the 8s timeout configuration (budget for scraper fallback)', async () => {
    httpClient.get.mockResolvedValueOnce({ data: {} });
    await fetchPlayerStats(MOCK_EPIC_ID);
    expect(httpClient.get).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ timeout: 8000 })
    );
  });
});
