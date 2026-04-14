/**
 * @file server.test.js
 * @description Integration tests for the Express server handlers and middleware.
 */

const request = require('supertest');

// Pre-mock services to prevent boot-up network calls
jest.mock('../../services/leaderboardService', () => ({
  initialize: jest.fn().mockResolvedValue()
}));
jest.mock('../../services/userService', () => ({
  seedAdmin: jest.fn().mockResolvedValue()
}));
jest.mock('../../utils/logger', () => ({
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn()
}));
jest.mock('../../middlewares/auth', () => ({
  requireAuth: jest.fn((req, res, next) => next()),
  optionalAuth: jest.fn((req, res, next) => next()),
  requireAdminKey: jest.fn((req, res, next) => next())
}));

const app = require('../../server');
const AppError = require('../../utils/AppError');
const playerService = require('../../services/playerService');
const statsService = require('../../services/statsService');

describe('Server Integration — Global Handlers', () => {

  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('GET /non-existent-route should return 404 HTML', async () => {
    const res = await request(app).get('/void-of-nothingness');
    expect(res.status).toBe(404);
    expect(res.type).toBe('text/html');
  });

  test('Global Error Handler should catch and serialize AppError', async () => {
    jest.spyOn(playerService, 'getPlayerData').mockRejectedValue(new AppError(418, 'I am a teapot'));
    jest.spyOn(statsService, 'recordError').mockResolvedValue();

    const res = await request(app).get('/api/search/Nikov');
    expect(res.status).toBe(418);
    expect(res.body.error).toBe('I am a teapot');
  });

  test('Global Error Handler should fallback to 500 for generic throws', async () => {
    jest.spyOn(playerService, 'getPlayerData').mockRejectedValue(new Error('Unexpected Crash'));
    jest.spyOn(statsService, 'recordError').mockResolvedValue();

    const res = await request(app).get('/api/search/Nikov');
    expect(res.status).toBe(500);
    expect(res.body.error).toBe('Internal server error or Oli Tracker unavailable.');
  });

  test('CORS should be enabled via options', async () => {
    const res = await request(app)
      .options('/api/stats')
      .set('Origin', 'http://localhost:3000');
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:3000');
  });
});
