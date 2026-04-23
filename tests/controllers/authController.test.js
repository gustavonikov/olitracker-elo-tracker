/**
 * @file authController.test.js
 * @description Integration tests for AuthController — login sessions, JWT issuance, and cookie security.
 */

const AuthController = require('../../controllers/authController');
const UserService = require('../../services/userService');
const adminService = require('../../services/adminService');
const jwt = require('jsonwebtoken');

jest.mock('../../services/userService');
jest.mock('../../services/adminService');
jest.mock('jsonwebtoken');
jest.mock('../../utils/logger', () => ({
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
  debug: jest.fn()
}));

describe('AuthController — Authentication & Sessions', () => {
  let req, res;

  beforeEach(() => {
    jest.clearAllMocks();
    req = {
      body: {},
      cookies: {},
      headers: {},
      user: null
    };
    res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
      cookie: jest.fn().mockReturnThis(),
      clearCookie: jest.fn().mockReturnThis()
    };

    adminService.getOverlayConfig.mockResolvedValue({ allowedPlayers: [] });
    UserService.updateLastActivity.mockResolvedValue(undefined);
  });

  describe('login()', () => {
    test('returns 400 if username or password missing', async () => {
      req.body = { username: 'user' };
      await AuthController.login(req, res);
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: expect.any(String) }));
    });

    test('returns 401 for invalid credentials', async () => {
      req.body = { username: 'user', password: 'wrong' };
      UserService.authenticate.mockResolvedValueOnce(null);

      await AuthController.login(req, res);
      expect(res.status).toHaveBeenCalledWith(401);
    });

    test('successfully logs in and sets secure cookie', async () => {
      const mockUser = { username: 'nikov', role: 'admin', playerName: 'Nikov', epicId: '123' };
      req.body = { username: 'nikov', password: 'secure' };

      UserService.authenticate.mockResolvedValueOnce(mockUser);
      jwt.sign.mockReturnValueOnce('mocked-jwt-token');

      await AuthController.login(req, res);

      expect(res.cookie).toHaveBeenCalledWith('token', 'mocked-jwt-token', expect.objectContaining({
        httpOnly: true,
        sameSite: 'strict'
      }));
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
        message: 'Login successful',
        user: expect.objectContaining({ username: 'nikov' })
      }));
    });

    test('[DTO Field Gate] login() passes displayUsername through when present', async () => {
      const mockUser = { username: 'nikov', role: 'admin', playerName: 'Nikov', epicId: '123', displayUsername: 'Nikov' };
      req.body = { username: 'nikov', password: 'secure' };
      UserService.authenticate.mockResolvedValueOnce(mockUser);
      jwt.sign.mockReturnValueOnce('mocked-jwt-token');

      await AuthController.login(req, res);

      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
        user: expect.objectContaining({ displayUsername: 'Nikov' })
      }));
      // Also assert JWT payload includes displayUsername
      expect(jwt.sign).toHaveBeenCalledWith(
        expect.objectContaining({ displayUsername: 'Nikov' }),
        expect.any(String),
        expect.any(Object)
      );
    });

    test('[DTO Field Gate] login() omits displayUsername from response when absent in user record', async () => {
      const mockUser = { username: 'nikov', role: 'admin', playerName: 'Nikov', epicId: '123' }; // no displayUsername
      req.body = { username: 'nikov', password: 'secure' };
      UserService.authenticate.mockResolvedValueOnce(mockUser);
      jwt.sign.mockReturnValueOnce('mocked-jwt-token');

      await AuthController.login(req, res);

      const call = res.json.mock.calls[0][0];
      expect(call.user.displayUsername).toBeUndefined();
    });
  });

  describe('logout()', () => {
    test('clears the token cookie', async () => {
      await AuthController.logout(req, res);
      expect(res.clearCookie).toHaveBeenCalledWith('token');
      expect(res.json).toHaveBeenCalledWith({ message: 'Logged out successfully.' });
    });
  });

  describe('me()', () => {
    test('returns 401 if req.user is missing', async () => {
      await AuthController.me(req, res);
      expect(res.status).toHaveBeenCalledWith(401);
    });

    test('returns fresh user data including overlay permission', async () => {
      req.user = { username: 'testplayer', role: 'player', playerName: 'Oli' };
      UserService.getUser.mockResolvedValueOnce({ username: 'testplayer', playerName: 'Oli', epicId: 'abc' });
      adminService.getOverlayConfig.mockResolvedValueOnce({ allowedPlayers: ['Oli'] });

      await AuthController.me(req, res);

      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
        user: expect.objectContaining({
          playerName: 'Oli',
          hasOverlayPermission: true
        })
      }));
    });

    test('[DTO Field Gate] me() passes displayUsername from freshUser when present', async () => {
      req.user = { username: 'testplayer', role: 'player', playerName: 'Oli' };
      UserService.getUser.mockResolvedValueOnce({
        username: 'testplayer', playerName: 'Oli', epicId: 'abc', displayUsername: 'TestPlayer'
      });
      adminService.getOverlayConfig.mockResolvedValueOnce({ allowedPlayers: [] });

      await AuthController.me(req, res);

      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
        user: expect.objectContaining({ displayUsername: 'TestPlayer' })
      }));
    });

    test('[DTO Field Gate] me() falls back to req.user.displayUsername when freshUser lacks it', async () => {
      req.user = { username: 'testplayer', role: 'player', playerName: 'Oli', displayUsername: 'TestPlayer_JWT' };
      UserService.getUser.mockResolvedValueOnce({ username: 'testplayer', playerName: 'Oli', epicId: 'abc' }); // no displayUsername
      adminService.getOverlayConfig.mockResolvedValueOnce({ allowedPlayers: [] });

      await AuthController.me(req, res);

      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
        user: expect.objectContaining({ displayUsername: 'TestPlayer_JWT' })
      }));
    });

    test('[DTO Field Gate] me() falls back to username when both sources lack displayUsername', async () => {
      req.user = { username: 'testplayer', role: 'player', playerName: 'Oli' }; // no displayUsername
      UserService.getUser.mockResolvedValueOnce({ username: 'testplayer', playerName: 'Oli', epicId: 'abc' }); // no displayUsername
      adminService.getOverlayConfig.mockResolvedValueOnce({ allowedPlayers: [] });

      await AuthController.me(req, res);

      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
        user: expect.objectContaining({ displayUsername: 'testplayer' })
      }));
    });
  });

  describe('changePassword()', () => {
    test('calls UserService.changePassword and returns success', async () => {
      req.user = { username: 'user' };
      req.body = { oldPassword: 'old', newPassword: 'new' };
      UserService.changePassword.mockResolvedValueOnce({ success: true });

      await AuthController.changePassword(req, res);

      expect(UserService.changePassword).toHaveBeenCalledWith('user', 'old', 'new');
      expect(res.json).toHaveBeenCalledWith({ message: 'Password changed successfully.' });
    });
  });
});
