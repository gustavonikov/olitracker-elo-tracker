const logger = require('./logger');

/**
 * General purpose utility functions for the application.
 */

const Utils = {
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
  },

  /**
   * Returns true if the given string is a valid Epic Games EpicID (32-char hex).
   * Used to detect whether an identifier is an epicId or a display name.
   *
   * @param {string} str - The string to check.
   * @returns {boolean}
   */
  isEpicId: (str) => /^[0-9a-f]{32}$/i.test(str)
};

module.exports = Utils;
