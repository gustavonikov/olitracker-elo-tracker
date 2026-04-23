const jwt = require('jsonwebtoken');
const { requireAuth, optionalAuth, requireAdmin } = require('../../middlewares/auth');

jest.mock('jsonwebtoken', () => ({
  verify: jest.fn(),
  sign: jest.fn()
}));

jest.mock('../../utils/logger', () => ({
  warn: jest.fn()
}));

const mockResponse = () => {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  res.redirect = jest.fn().mockReturnValue(res);
  res.sendFile = jest.fn().mockReturnValue(res);
  res.send = jest.fn().mockReturnValue(res);
  res.cookie = jest.fn();
  res.clearCookie = jest.fn();
  return res;
};

describe('Auth Middleware', () => {
  let req;
  let res;
  let next;

  beforeEach(() => {
    req = {
      query: {},
      cookies: {},
      headers: {},
      originalUrl: '/api/search/Nikov'
    };
    res = mockResponse();
    next = jest.fn();
    jest.clearAllMocks();
  });

  describe('JWT Extraction Priority (attemptAuthentication)', () => {
    const validUser = { username: 'testuser', role: 'user' };

    test('1. prioritizes valid cookie and renews session', () => {
      req.cookies.token = 'cookie-token';
      req.query.token = 'query-token'; // Should be ignored because cookie came first
      jwt.verify.mockReturnValueOnce(validUser);
      jwt.sign.mockReturnValueOnce('renewed-token');

      requireAuth(req, res, next);

      expect(jwt.verify).toHaveBeenCalledWith('cookie-token', expect.any(String));
      expect(res.cookie).toHaveBeenCalledWith('token', 'renewed-token', expect.any(Object));
      expect(req.user).toEqual(validUser);
      expect(next).toHaveBeenCalled();
    });

    test('[DTO Field Gate] rolling renewal preserves displayUsername in re-signed JWT', () => {
      const userWithDisplay = { username: 'testuser', role: 'user', displayUsername: 'TestUser' };
      req.cookies.token = 'cookie-token';
      jwt.verify.mockReturnValueOnce(userWithDisplay);
      jwt.sign.mockReturnValueOnce('renewed-token');

      requireAuth(req, res, next);

      expect(jwt.sign).toHaveBeenCalledWith(
        expect.objectContaining({ displayUsername: 'TestUser' }),
        expect.any(String),
        expect.any(Object)
      );
    });

    test('2. falls back to query token if cookie is invalid', () => {
      req.cookies.token = 'bad-cookie';
      req.query.token = 'good-query-token';

      // First call (cookie) throws
      jwt.verify.mockImplementationOnce(() => { throw new Error('Expired'); });
      // Second call (query) succeeds
      jwt.verify.mockReturnValueOnce(validUser);

      requireAuth(req, res, next);

      expect(res.clearCookie).toHaveBeenCalledWith('token');
      expect(jwt.verify).toHaveBeenCalledWith('good-query-token', expect.any(String));
      expect(req.user).toEqual(validUser);
      expect(next).toHaveBeenCalled();
    });

    test('3. accepts Bearer token from header', () => {
      req.headers.authorization = 'Bearer header-token';
      jwt.verify.mockReturnValueOnce(validUser);

      requireAuth(req, res, next);

      expect(jwt.verify).toHaveBeenCalledWith('header-token', expect.any(String));
      expect(req.user).toEqual(validUser);
      expect(next).toHaveBeenCalled();
    });
  });

  describe('Access Control Rules', () => {
    test('requireAuth: blocks with 401 JSON for standard API route', () => {
      req.originalUrl = '/api/overlay/Nikov';
      requireAuth(req, res, next);

      expect(req.user).toBeNull();
      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({ error: expect.stringContaining('Unauthorized') });
      expect(next).not.toHaveBeenCalled();
    });

    test('requireAuth: redirects to login for HTML requests', () => {
      req.originalUrl = '/dashboard';
      req.headers.accept = 'text/html';
      requireAuth(req, res, next);

      expect(res.redirect).toHaveBeenCalledWith('/login?redirect=%2Fdashboard');
      expect(next).not.toHaveBeenCalled();
    });

    test('requireAuth: (GHOST PROTOCOL) returns 404 for sensitive API routes', () => {
      req.originalUrl = '/api/admin/config';
      requireAuth(req, res, next);

      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({ error: 'Not Found' });
    });

    test('requireAuth: (GHOST PROTOCOL) returns 404 HTML for browser requests', () => {
      req.originalUrl = '/admin';
      req.headers.accept = 'text/html';
      requireAuth(req, res, next);

      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.sendFile).toHaveBeenCalled();
    });

    test('optionalAuth: attaches user if valid but continues anyway', () => {
      req.query.token = 'good-token';
      jwt.verify.mockReturnValueOnce({ username: 'testuser' });

      optionalAuth(req, res, next);

      expect(req.user).toBeDefined();
      expect(next).toHaveBeenCalled();
    });

    test('optionalAuth: leaves user null but continues if missing', () => {
      optionalAuth(req, res, next);

      expect(req.user).toBeNull();
      expect(next).toHaveBeenCalled();
    });
  });

  describe('Admin Role Control', () => {
    test('requireAdmin: allows access if user is admin', () => {
      req.headers.authorization = 'Bearer admin-token';
      jwt.verify.mockReturnValueOnce({ username: 'admin', role: 'admin' });

      requireAdmin(req, res, next);

      expect(next).toHaveBeenCalled();
    });

    test('requireAdmin: 403 Forbidden if user is authenticated but not admin', () => {
      req.headers.authorization = 'Bearer standard-token';
      jwt.verify.mockReturnValueOnce({ username: 'user', role: 'user' });

      requireAdmin(req, res, next);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.json).toHaveBeenCalledWith({ error: expect.stringContaining('Forbidden') });
      expect(next).not.toHaveBeenCalled();
    });
  });
});
