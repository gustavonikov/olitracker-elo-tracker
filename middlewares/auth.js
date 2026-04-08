const jwt = require('jsonwebtoken');
const logger = require('../utils/logger');

const JWT_SECRET = process.env.JWT_SECRET || 'fallback-secret-for-dev-only';
const INTERNAL_KEY = process.env.INTERNAL_KEY;

/**
 * Middleware: Verify JWT from cookie.
 * Injects req.user if valid.
 */
function optionalAuth(req, res, next) {
  const MASTER_KEY = process.env.ADMIN_SECRET;
  const tokenFromQuery = req.query.key || req.query.token;
  const tokenFromHeader = (req.headers['authorization'] || '').replace('Bearer ', '').trim();
  const tokenFromCookie = req.cookies?.token;

  // 1. Try Legacy 'God Mode' Bypass
  if (MASTER_KEY && (tokenFromQuery === MASTER_KEY || tokenFromHeader === MASTER_KEY)) {
    req.user = { username: 'root_admin', playerName: 'Nikov (GodMode)', role: 'admin' };
    return next();
  }

  // 2. Try Modern JWT
  const effectiveToken = tokenFromCookie || tokenFromHeader || (req.query.token ? req.query.token : null);
  if (effectiveToken) {
    try {
      const decoded = jwt.verify(effectiveToken, JWT_SECRET);
      req.user = decoded;
    } catch (err) {
      logger.warn(`[AuthMiddleware] Optional auth failed: ${err.message}`);
      if (tokenFromCookie) res.clearCookie('token');
    }
  }
  next();
}

/**
 * Middleware: Enforce authentication.
 * Redirects HTML requests to /login, returns 401 for others.
 */
function requireAuth(req, res, next) {
  const MASTER_KEY = process.env.ADMIN_SECRET;
  const tokenFromQuery = req.query.key || req.query.token;
  const tokenFromHeader = (req.headers['authorization'] || '').replace('Bearer ', '').trim();
  const tokenFromCookie = req.cookies?.token;

  const isHtmlRequest = (req.headers['accept'] || '').includes('text/html');

  // 1. Try Legacy 'God Mode' Bypass (Query or Header)
  if (MASTER_KEY && (tokenFromQuery === MASTER_KEY || tokenFromHeader === MASTER_KEY)) {
    req.user = { username: 'root_admin', playerName: 'Nikov (GodMode)', role: 'admin' };
    return next();
  }

  // 1.1 Try Automation Bypass (INTERNAL_KEY)
  if (INTERNAL_KEY && (tokenFromQuery === INTERNAL_KEY || tokenFromHeader === INTERNAL_KEY)) {
    req.user = { username: 'internal_service', role: 'admin' };
    return next();
  }

  // 2. Try Modern JWT (Cookie, Header, or Query)
  const effectiveToken = tokenFromCookie || tokenFromHeader || (req.query.token ? req.query.token : null);
  if (effectiveToken) {
    try {
      const decoded = jwt.verify(effectiveToken, JWT_SECRET);
      req.user = decoded;
      return next();
    } catch (err) {
      logger.warn(`[AuthMiddleware] Auth failed: ${err.message}`);
      if (tokenFromCookie) res.clearCookie('token');
    }
  }

  // 3. Fallback to Login
  if (isHtmlRequest) return res.redirect(`/login?redirect=${encodeURIComponent(req.originalUrl || req.url)}`);
  return res.status(401).json({ error: 'Unauthorized: Access Token or Master Key required.' });
}

/**
 * Middleware: Enforce Admin role.
 */
function requireAdmin(req, res, next) {
  requireAuth(req, res, () => {
    if (req.user?.role !== 'admin') {
      const isHtmlRequest = (req.headers['accept'] || '').includes('text/html');
      if (isHtmlRequest) return res.status(403).send('<h1>403 Forbidden</h1><p>Admin access required.</p>');
      return res.status(403).json({ error: 'Forbidden: Admin access only.' });
    }
    next();
  });
}

/**
 * Legacy Support: For existing routes using requireAdminKey.
 * Validates either JWT or the legacy MASTER_KEY (for backward compatibility during migration).
 */
function requireAdminKey(req, res, next) {
  const MASTER_KEY = process.env.ADMIN_SECRET;
  const tokenFromQuery = req.query.key || req.query.token;
  const tokenFromHeader = (req.headers['authorization'] || '').replace('Bearer ', '').trim();
  const tokenFromCookie = req.cookies?.token;

  const isHtmlRequest = (req.headers['accept'] || '').includes('text/html');

  // 1. Try Legacy 'God Mode' Bypass (Query or Header)
  if (MASTER_KEY && (tokenFromQuery === MASTER_KEY || tokenFromHeader === MASTER_KEY)) {
    req.user = { username: 'root_admin', playerName: 'Nikov (GodMode)', role: 'admin' };
    return next();
  }

  // 1.1 Try Automation Bypass (INTERNAL_KEY)
  if (INTERNAL_KEY && (tokenFromQuery === INTERNAL_KEY || tokenFromHeader === INTERNAL_KEY)) {
    req.user = { username: 'internal_service', role: 'admin' };
    return next();
  }

  // 2. Try Modern JWT (Cookie, Header, or Query)
  const effectiveToken = tokenFromCookie || tokenFromHeader || (req.query.token ? req.query.token : null);
  if (effectiveToken) {
    try {
      const decoded = jwt.verify(effectiveToken, JWT_SECRET);
      if (decoded.role === 'admin') {
        req.user = decoded;
        return next();
      }
    } catch (err) {
      logger.warn(`[AuthMiddleware] AdminKey check failed: ${err.message}`);
      if (tokenFromCookie) res.clearCookie('token');
    }
  }

  // 3. Fallback to Login
  if (isHtmlRequest) return res.redirect(`/login?redirect=${encodeURIComponent(req.originalUrl || req.url)}`);
  return res.status(401).json({ error: 'Unauthorized: Master Key or Admin Session required.' });
}

module.exports = { 
  optionalAuth,
  requireAuth, 
  requireAdmin,
  requireAdminKey 
};
