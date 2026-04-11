const crypto = require('crypto');
const logger = require('./logger');

/**
 * General purpose utility functions for the application.
 */

const Utils = {
  /**
   * Generates a unique, server-side signature for a player's overlay.
   * Matches the original server.js logic for 100% compatibility.
   * 
   * @param {string} username - Player username.
   * @returns {string} The 16-character HMAC signature or error string.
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
   * Asynchronous wait/sleep helper.
   * 
   * @param {number} ms - Milliseconds to wait.
   * @returns {Promise<void>}
   * @async
   */
  sleep: (ms) => new Promise(r => setTimeout(r, ms)),

  /**
   * Formats location information from Vercel edge headers.
   * 
   * @param {Object} headers - Request headers object.
   * @returns {string} Formatted city, country and IP string.
   */
  formatLocation: (headers) => {
    const city = headers['x-vercel-ip-city'] ? decodeURIComponent(headers['x-vercel-ip-city']) : null;
    const country = headers['x-vercel-ip-country'];
    const ip = (headers['x-forwarded-for'] || '').split(',')[0].trim() || '?.?.?.?';
    return `${city ? `${city}${country ? `, ${country}` : ''}` : 'Localhost/Unknown'} | IP: ${ip}`;
  },

  /**
   * Extends basic error logging with module prefixes.
   * 
   * @param {string} module - The name of the module reporting the error.
   * @param {string} message - Contextual message.
   * @param {Error|string} err - The error object or message.
   * @returns {void}
   */
  logError: (module, message, err) => {
    logger.error(`[${module}] ❌ ${message}: ${err?.message || err}`);
  }
};

module.exports = Utils;
