const crypto = require('crypto');
const logger = require('./logger');

/**
 * General purpose utility functions for the application.
 */

const Utils = {
  /**
   * Generates a unique, server-side signature for a player's overlay.
   * Matches the original server.js logic for 100% compatibility.
   */
  generateOverlaySignature: (username) => {
    if (!username) return '';
    const masterKey = (process.env.ADMIN_SECRET || process.env.CRON_SECRET || '').trim();
    if (!masterKey) return 'no-admin-key-set';

    return crypto
      .createHmac('sha256', masterKey)
      .update(username.toLowerCase())
      .digest('hex')
      .substring(0, 16); // Must match original length
  },

  /**
   * Asynchronous wait/sleep.
   * @param {number} ms - Milliseconds to wait.
   */
  sleep: (ms) => new Promise(r => setTimeout(r, ms)),

  /**
   * Formats location information from Vercel edge headers.
   * @param {Object} headers - Request headers.
   * @returns {string} - Formatted city, country or Localhost.
   */
  formatLocation: (headers) => {
    const city = headers['x-vercel-ip-city'] ? decodeURIComponent(headers['x-vercel-ip-city']) : null;
    const country = headers['x-vercel-ip-country'];
    const ip = (headers['x-forwarded-for'] || '').split(',')[0].trim() || '?.?.?.?';
    return `${city ? `${city}${country ? `, ${country}` : ''}` : 'Localhost/Unknown'} | IP: ${ip}`;
  },

  /**
   * Extends basic error logging with timestamps or specific prefixes.
   */
  logError: (module, message, err) => {
    logger.error(`[${module}] ❌ ${message}: ${err?.message || err}`);
  }
};

module.exports = Utils;
