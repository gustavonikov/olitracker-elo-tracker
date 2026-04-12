const jwt = require('jsonwebtoken');
const UserService = require('../services/userService');
const adminService = require('../services/adminService');
const logger = require('../utils/logger');
const CONFIG = require('../config/config');

const JWT_SECRET = process.env.JWT_SECRET || 'fallback-secret-for-dev-only'; // User should set this in Vercel

/**
 * Handles Authentication requests.
 */
class AuthController {
  /**
   * Validates credentials and issues a JWT cookie.
   * 
   * @param {import('express').Request} req - Express request object.
   * @param {import('express').Response} res - Express response object.
   * @returns {Promise<void>}
   * @async
   */
  static async login(req, res) {
    const { username, password } = req.body;

    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required.' });
    }

    try {
      const user = await UserService.authenticate(username, password);

      if (!user) {
        return res.status(401).json({ error: 'Invalid credentials.' });
      }

      // Create JWT (Valid for 1 year for Overlay stability)
      const token = jwt.sign(
        { username: user.username, role: user.role, playerName: user.playerName },
        JWT_SECRET,
        { expiresIn: CONFIG.AUTH.SESSION_OVERLAY }
      );

      // Set cookie (Browser only, shorter window)
      res.cookie('token', token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'strict',
        maxAge: CONFIG.AUTH.SESSION_BROWSER
      });

      // [V5.3] Account-level permission check (Live Redis Sync)
      const overlayConfig = await adminService.getOverlayConfig();
      const allowedPlayers = (overlayConfig.allowedPlayers || []).map(p => p.trim().toLowerCase());
      const hasOverlayPermission = user.role === 'admin' || (user.playerName && allowedPlayers.includes(user.playerName.toLowerCase()));

      // [V6.0] Return epicId so frontend can generate optimized overlay link (UUID-based, Zero-Redis polling)
      // Source: auth:users[username].epicId — persisted at registration or by seed endpoint.
      let epicId = null;
      if (user.playerName) {
        try {
          epicId = await UserService.getEpicIdByPlayerName(user.playerName);
        } catch (err) { logger.warn(`[Auth] Could not resolve epicId for '${user.playerName}': ${err.message}`); }
      }

      const display = user.displayUsername || user.username;
      logger.info(`[Auth] User '${display}' logged in successfully (Overlay: ${hasOverlayPermission}).`);
      res.json({
        message: 'Login successful',
        user: { username: user.username, role: user.role, playerName: user.playerName, epicId, hasOverlayPermission }
      });
    } catch (err) {
      logger.error(`[Auth] Login error: ${err.message}`);
      res.status(500).json({ error: 'Internal server error during login.' });
    }
  }

  /**
   * Clears the authentication cookie.
   * 
   * @param {import('express').Request} req - Express request object.
   * @param {import('express').Response} res - Express response object.
   * @returns {Promise<void>}
   * @async
   */
  static async logout(req, res) {
    const username = req.user?.username || 'unknown';
    res.clearCookie('token');
    logger.info(`[Auth] User ${username} logged out.`);
    res.json({ message: 'Logged out successfully.' });
  }

  /**
   * Returns information about the currently logged in user.
   * 
   * @param {import('express').Request} req - Express request object.
   * @param {import('express').Response} res - Express response object.
   * @returns {Promise<void>}
   * @async
   */
  static async me(req, res) {
    if (!req.user) {
      return res.status(401).json({ error: 'Not authenticated' });
    }

    const { username, role, playerName } = req.user;
    const token = req.cookies?.token || (req.headers['authorization'] || '').replace('Bearer ', '').trim();

    // [V5.3] Account-level permission check (Live Redis Sync)
    const overlayConfig = await adminService.getOverlayConfig();
    const allowedPlayers = (overlayConfig.allowedPlayers || []).map(p => p.trim().toLowerCase());
    const hasOverlayPermission = role === 'admin' || (playerName && allowedPlayers.includes(playerName.toLowerCase()));

    // [V6.0] Return epicId for optimized overlay link generation
    // Source: auth:users[username].epicId — persisted at registration or by seed endpoint.
    let epicId = null;
    if (playerName) {
      try {
        epicId = await UserService.getEpicIdByPlayerName(playerName);
      } catch (err) { logger.warn(`[Auth] Could not resolve epicId for '${playerName}': ${err.message}`); }
    }

    const display = req.user.displayUsername || username;
    logger.info(`[Auth] Identifying user '${display}' (Role: ${role}, Overlay: ${hasOverlayPermission}) via /auth/me`);

    res.json({
      user: { username, role, playerName, epicId, hasOverlayPermission },
      token // Exposed for overlay link generation
    });
  }
  /**
   * Securely changes password for the currently authenticated user.
   * 
   * @param {import('express').Request} req - Express request object.
   * @param {import('express').Response} res - Express response object.
   * @returns {Promise<void>}
   * @async
   */
  static async changePassword(req, res) {
    if (!req.user) return res.status(401).json({ error: 'Not authenticated' });
    const { oldPassword, newPassword } = req.body;

    if (!oldPassword || !newPassword) {
      return res.status(400).json({ error: 'Both current and new passwords are required.' });
    }

    try {
      const result = await UserService.changePassword(req.user.username, oldPassword, newPassword);
      if (result.success) {
        logger.info(`[Auth] User '${req.user.username}' changed password successfully.`);
        res.json({ message: 'Password changed successfully.' });
      } else {
        res.status(400).json({ error: result.error });
      }
    } catch (err) {
      logger.error(`[Auth] Change password error: ${err.message}`);
      res.status(500).json({ error: 'Internal server error.' });
    }
  }
}

module.exports = AuthController;
