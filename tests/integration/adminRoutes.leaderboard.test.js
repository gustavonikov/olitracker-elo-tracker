/**
 * @file adminRoutes.leaderboard.test.js
 * @description Integration tests for GET /api/admin/refresh-leaderboard (?mode= whitelist).
 */

const request = require('supertest');

const mockRefreshBr = jest.fn().mockResolvedValue();
const mockRefreshReload = jest.fn().mockResolvedValue();
const mockForMode = jest.fn((mode) => ({ refreshCache: mode === 'reload' ? mockRefreshReload : mockRefreshBr }));

jest.mock('../../services/leaderboardService', () => ({
  initialize: jest.fn().mockResolvedValue(),
  forMode: (...args) => mockForMode(...args)
}));
jest.mock('../../utils/logger', () => ({
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
  debug: jest.fn()
}));
jest.mock('../../middlewares/auth', () => ({
  requireAuth: jest.fn((req, res, next) => next()),
  optionalAuth: jest.fn((req, res, next) => next()),
  requireAdminKey: jest.fn((req, res, next) => next())
}));

const app = require('../../server');

describe('GET /api/admin/refresh-leaderboard — mode param', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRefreshBr.mockResolvedValue();
    mockRefreshReload.mockResolvedValue();
  });

  test('defaults to br when mode is absent (existing BR cron is unchanged)', async () => {
    const res = await request(app).get('/api/admin/refresh-leaderboard?source=cron');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('Refresh success');
    expect(res.body.mode).toBe('br');
    expect(mockForMode).toHaveBeenCalledWith('br');
    expect(mockRefreshBr).toHaveBeenCalledWith('cron');
    expect(mockRefreshReload).not.toHaveBeenCalled();
  });

  test('mode=reload refreshes the Reload leaderboard only', async () => {
    const res = await request(app).get('/api/admin/refresh-leaderboard?mode=reload&source=cron');

    expect(res.status).toBe(200);
    expect(res.body.mode).toBe('reload');
    expect(mockForMode).toHaveBeenCalledWith('reload');
    expect(mockRefreshReload).toHaveBeenCalledWith('cron');
    expect(mockRefreshBr).not.toHaveBeenCalled();
  });

  test('mode is case-insensitive', async () => {
    const res = await request(app).get('/api/admin/refresh-leaderboard?mode=RELOAD');

    expect(res.status).toBe(200);
    expect(res.body.mode).toBe('reload');
  });

  test('unknown mode is rejected with 400 and triggers no refresh', async () => {
    const res = await request(app).get('/api/admin/refresh-leaderboard?mode=ranked-zero-build');

    expect(res.status).toBe(400);
    expect(res.body.status).toBe('Refresh failed');
    expect(res.body.error).toMatch(/Invalid mode/);
    expect(mockRefreshBr).not.toHaveBeenCalled();
    expect(mockRefreshReload).not.toHaveBeenCalled();
  });

  test('repeated mode param (array) is rejected with 400', async () => {
    const res = await request(app).get('/api/admin/refresh-leaderboard?mode=br&mode=reload');

    expect(res.status).toBe(400);
  });

  test('refresh failure returns 500 for cron source', async () => {
    mockRefreshReload.mockRejectedValue(new Error('Oli down'));

    const res = await request(app).get('/api/admin/refresh-leaderboard?mode=reload&source=cron');

    expect(res.status).toBe(500);
    expect(res.body.error).toBe('Oli down');
  });

  test('source=admin redirects back to the dashboard on success', async () => {
    const res = await request(app).get('/api/admin/refresh-leaderboard?mode=reload&source=admin&key=abc');

    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/admin?key=abc&refreshed=1');
  });
});
