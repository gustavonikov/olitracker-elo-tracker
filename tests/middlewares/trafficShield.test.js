const trafficShield = require('../../middlewares/trafficShield');

jest.mock('../../utils/logger', () => ({
  debug: jest.fn(),
  warn: jest.fn(),
  info: jest.fn(),
  error: jest.fn()
}));

function makeReq({ userAgent = 'Mozilla/5.0', path = '/dashboard' } = {}) {
  return {
    headers: { 'user-agent': userAgent },
    path
  };
}

function makeRes() {
  const res = {
    status: jest.fn().mockReturnThis(),
    end: jest.fn().mockReturnThis(),
    setHeader: jest.fn(),
    sendFile: jest.fn()
  };
  return res;
}

describe('trafficShield middleware', () => {
  let next;

  beforeEach(() => {
    next = jest.fn();
  });

  describe('CASE A: Bot UA short-circuit', () => {
    test('returns 204 for known bot UA (vercel-favicon)', () => {
      const req = makeReq({ userAgent: 'vercel-favicon-bot/1.0' });
      const res = makeRes();

      trafficShield(req, res, next);

      expect(res.status).toHaveBeenCalledWith(204);
      expect(res.end).toHaveBeenCalled();
      expect(next).not.toHaveBeenCalled();
    });

    test('bot UA matching is case-insensitive', () => {
      const req = makeReq({ userAgent: 'Vercel-Favicon/2.0' });
      const res = makeRes();

      trafficShield(req, res, next);

      expect(res.status).toHaveBeenCalledWith(204);
      expect(next).not.toHaveBeenCalled();
    });
  });

  describe('CASE B: Static asset path', () => {
    test.each([
      '/favicon.ico',
      '/favicon.png',
      '/robots.txt',
      '/sitemap.xml',
      '/manifest.json'
    ])('serves %s directly with edge cache headers', (assetPath) => {
      const req = makeReq({ path: assetPath });
      const res = makeRes();

      trafficShield(req, res, next);

      expect(res.setHeader).toHaveBeenCalledWith(
        'Cache-Control',
        expect.stringContaining('public')
      );
      expect(res.sendFile).toHaveBeenCalled();
      expect(next).not.toHaveBeenCalled();
    });
  });

  describe('CASE C: Legitimate request', () => {
    test('calls next() for normal user requests', () => {
      const req = makeReq({ userAgent: 'Mozilla/5.0', path: '/dashboard' });
      const res = makeRes();

      trafficShield(req, res, next);

      expect(next).toHaveBeenCalled();
      expect(res.status).not.toHaveBeenCalled();
    });

    test('calls next() for API requests', () => {
      const req = makeReq({ path: '/api/player/data' });
      const res = makeRes();

      trafficShield(req, res, next);

      expect(next).toHaveBeenCalled();
    });

    test('calls next() when user-agent header is absent', () => {
      const req = { headers: {}, path: '/dashboard' };
      const res = makeRes();

      trafficShield(req, res, next);

      expect(next).toHaveBeenCalled();
    });
  });
});
