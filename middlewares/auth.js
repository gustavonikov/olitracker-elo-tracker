const jwt = require('jsonwebtoken');
const path = require('path');
const logger = require('../utils/logger');
const CONFIG = require('../config/config');

const JWT_SECRET = process.env.JWT_SECRET || 'fallback-secret-for-dev-only';
const INTERNAL_KEY = process.env.INTERNAL_KEY;
const SESSION_BROWSER = CONFIG.AUTH?.SESSION_BROWSER || 2592000000;

// --- 🛡️ Auth Strategy Engine (Senior Architecture) ---

/** @typedef {Object} AuthUser */

/**
 * Strategy Registry for various authentication methods.
 * Each strategy must return a User object if successful, or null.
 */
const AuthStrategies = {
  /**
   * God Mode: Master Secret Bypass.
   */
  masterKey: (req) => {
    const MASTER_KEY = process.env.ADMIN_SECRET;
    const provided = req.query.key || req.query.token || (req.headers['authorization'] || '').replace('Bearer ', '').trim();
    if (MASTER_KEY && provided === MASTER_KEY) {
      return { username: 'root_admin', playerName: 'Nikov (GodMode)', role: 'admin' };
    }
    return null;
  },

  /**
   * Service Bypass: Internal Automation.
   */
  internalKey: (req) => {
    const provided = req.query.key || req.query.token || (req.headers['authorization'] || '').replace('Bearer ', '').trim();
    if (INTERNAL_KEY && provided === INTERNAL_KEY) {
      return { username: 'internal_service', role: 'admin' };
    }
    return null;
  },

  /**
   * Session: JWT Verification & Rolling Renewal.
   */
  jwt: (req, res) => {
    const tokenFromCookie = req.cookies?.token;
    const tokenFromHeader = (req.headers['authorization'] || '').replace('Bearer ', '').trim();
    const tokenFromQuery = req.query.token;

    // 1. Try Cookie First (Browser Flow)
    if (tokenFromCookie) {
      try {
        const decoded = jwt.verify(tokenFromCookie, JWT_SECRET);

        // Rolling Session: Renew browser cookie
        // [V6.2] Preserve epicId undefined vs null distinction:
        //   undefined (key absent) = pre-V6.2 token, re-login will fix it if account has epicId in DB.
        //   null (key present) = fresh login but account has no epicId registered — re-login won't help.
        const epicIdField = 'epicId' in decoded ? { epicId: decoded.epicId } : {};
        const renewedToken = jwt.sign(
          { username: decoded.username, role: decoded.role, playerName: decoded.playerName, displayUsername: decoded.displayUsername, ...epicIdField },
          JWT_SECRET,
          { expiresIn: CONFIG.AUTH.SESSION_OVERLAY }
        );
        res.cookie('token', renewedToken, {
          httpOnly: true,
          secure: process.env.NODE_ENV === 'production',
          sameSite: 'strict',
          maxAge: SESSION_BROWSER
        });
        return decoded;
      } catch (err) {
        logger.warn(`[AuthStrategy] Cookie JWT failed, clearing and falling back: ${err.message}`);
        // [V6.2] Cookie existed but failed verification → session expired/rotated. Signal for redirect reason.
        req._sessionExpired = true;
        res.clearCookie('token');
        // Fall through to check other sources
      }
    }

    // 2. Try Header or Query (OBS / API Flow)
    const externalToken = tokenFromHeader || tokenFromQuery;
    if (externalToken) {
      try {
        return jwt.verify(externalToken, JWT_SECRET);
      } catch (err) {
        logger.warn(`[AuthStrategy] External JWT failed: ${err.message}`);
        return null;
      }
    }

    return null;
  }
};

/**
 * Unified Pipeline Executor.
 * Iterates through available strategies until one provides an identity.
 *
 * @param {import('express').Request} req - Express request object.
 * @param {import('express').Response} res - Express response object.
 * @returns {AuthUser|null} The authenticated user object or null.
 */
function attemptAuthentication(req, res) {
  for (const strategy of Object.values(AuthStrategies)) {
    const user = strategy(req, res);
    if (user) return user;
  }
  return null;
}

// --- 🛂 Standard Middlewares ---

/**
 * Middleware: Verify identity but do not block a guest visitor.
 * Attaches req.user if authentication succeeds.
 *
 * @param {import('express').Request} req - Express request object.
 * @param {import('express').Response} res - Express response object.
 * @param {import('express').NextFunction} next - Express next function.
 * @returns {void}
 */
function optionalAuth(req, res, next) {
  req.user = attemptAuthentication(req, res);
  next();
}

/**
 * Middleware: Enforce identity. Blocks unauthorized access.
 * Implements [GHOST PROTOCOL] returns 404 for sensitive paths to unauthenticated users.
 *
 * @param {import('express').Request} req - Express request object.
 * @param {import('express').Response} res - Express response object.
 * @param {import('express').NextFunction} next - Express next function.
 * @returns {void}
 */
function requireAuth(req, res, next) {
  req.user = attemptAuthentication(req, res);

  if (req.user) return next();

  // [GHOST PROTOCOL] If the path is sensitive (Admin), we return 404 to hide its existence
  const sensitivePaths = ['/admin', '/api/admin'];
  const isSensitive = sensitivePaths.some(path => (req.originalUrl || req.url).startsWith(path));

  if (isSensitive) {
    // If it's a sensitive route, act like it doesn't exist (Stealth Mode)
    const isHtml = (req.headers['accept'] || '').includes('text/html');
    if (isHtml) {
      return res.status(404).sendFile(path.join(__dirname, '../public/404.html'));
    }
    return res.status(404).json({ error: 'Not Found' });
  }

  // Failure: Redirect HTML or Error JSON for standard pages
  const isHtml = (req.headers['accept'] || '').includes('text/html');
  if (isHtml) {
    const target = encodeURIComponent(req.originalUrl || req.url);
    const reason = req._sessionExpired ? '&reason=session_expired' : '';
    return res.redirect(`/login?redirect=${target}${reason}`);
  }
  // [V6.2] Include reason in JSON so fetch callers can forward it to the login redirect.
  const errPayload = { error: 'Unauthorized: Valid Session or Master Key required.' };
  if (req._sessionExpired) errPayload.reason = 'session_expired';
  return res.status(401).json(errPayload);
}

/**
 * Middleware: Enforce Administrative role.
 * Wraps requireAuth and additionally checks user role.
 *
 * @param {import('express').Request} req - Express request object.
 * @param {import('express').Response} res - Express response object.
 * @param {import('express').NextFunction} next - Express next function.
 * @returns {void}
 */
function requireAdmin(req, res, next) {
  // GHOST PROTOCOL: If unauthenticated person tries to access /admin, give them a 404 (total stealth)
  // We use requireAuth internally
  requireAuth(req, res, () => {
    if (req.user?.role === 'admin') return next();

    const isHtml = (req.headers['accept'] || '').includes('text/html');
    if (isHtml) return res.status(403).send('<h1>403 Forbidden</h1><p>Admin access required.</p>');
    return res.status(403).json({ error: 'Forbidden: Admin access only.' });
  });
}

/**
 * Legacy Support Proxy: Maps to requireAdmin for backward compatibility.
 *
 * @param {import('express').Request} req - Express request object.
 * @param {import('express').Response} res - Express response object.
 * @param {import('express').NextFunction} next - Express next function.
 * @returns {void}
 */
function requireAdminKey(req, res, next) {
  requireAdmin(req, res, next);
}

module.exports = {
  optionalAuth,
  requireAuth,
  requireAdmin,
  requireAdminKey
};
