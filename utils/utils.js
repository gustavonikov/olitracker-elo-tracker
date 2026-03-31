/**
 * General purpose utility functions for the application.
 */

const Utils = {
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
    return city ? `${city}${country ? `, ${country}` : ''}` : 'Localhost/Unknown';
  },

  /**
   * Extends basic error logging with timestamps or specific prefixes.
   */
  logError: (module, message, err) => {
    console.error(`[${module}] ❌ ${message}:`, err?.message || err);
  }
};

module.exports = Utils;
