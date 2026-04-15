const path = require('path');
const logger = require('../utils/logger');

/**
 * [SENIOR INFRA] Traffic Shield Middleware
 * Prevents unnecessary serverless function execution and service booting
 * for known bots and trivial asset probes.
 */

// 1. Defined Bot User-Agent List (Infrastructure probes that don't need app logic)
const BOT_UA_KEYWORDS = [
  'vercel-favicon' // Minimalist block to save CPU on specific high-frequency infra probes
];

// 2. Trivial Asset Path List
const ASSET_PATHS = [
  '/favicon.ico',
  '/favicon.png',
  '/robots.txt',
  '/sitemap.xml',
  '/manifest.json'
];

/**
 * Traffic Shield Handler
 *
 * @param {import('express').Request} req - Express request
 * @param {import('express').Response} res - Express response
 * @param {import('express').NextFunction} next - Next handler
 */
function trafficShield(req, res, next) {
  const userAgent = req.headers['user-agent'] || '';
  const isBot = BOT_UA_KEYWORDS.some(keyword => userAgent.toLowerCase().includes(keyword.toLowerCase()));

  // CASE A: Known Bot Hit
  if (isBot) {
    logger.debug(`[Shield] 🛡️ Short-circuit Bot UA: ${userAgent} -> 204 No Content`);
    return res.status(204).end();
  }

  // CASE B: Trivial Asset Request
  if (ASSET_PATHS.includes(req.path)) {
    logger.debug(`[Shield] 🛡️ Serving Static Asset directly: ${req.path}`);
    const filename = req.path.split('/').pop();

    // Cache static assets for 1 day at the edge (Optimized for Vercel)
    res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=86400, stale-while-revalidate=43200');

    // __dirname is the middleware folder, public is parent/public
    return res.sendFile(path.join(__dirname, '../public', filename), (err) => {
      if (err) {
        logger.warn(`[Shield] Static asset miss for ${req.path}: ${err.message}`);
        res.status(404).end();
      }
    });
  }

  // CASE C: Legitimate User Request -> Pass through
  next();
}

module.exports = trafficShield;
