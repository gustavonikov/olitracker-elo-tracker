/**
 * httpClient.js — Resilient HTTP Client Adapter
 *
 * Wraps native `fetch` behind a stable interface so the entire codebase
 * is decoupled from the underlying HTTP library. Swapping to axios, got,
 * or undici in the future requires changes only in this single file.
 *
 * Interface: { get(url, options?) → Promise<{ data, status, headers }> }
 */

const logger = require('./logger');

/**
 * Performs an HTTP GET request using native fetch.
 *
 * @param {string} url - The full URL to request.
 * @param {Object} [options={}] - Optional fetch configuration overrides.
 * @param {Object} [options.headers] - Additional request headers.
 * @param {number} [options.timeout=10000] - Timeout in milliseconds.
 * @returns {Promise<{ data: any, status: number, headers: Headers }>}
 * @throws {Error} Normalized error with `.status` property for HTTP failures.
 * @async
 */
async function get(url, options = {}) {
  const { timeout = 10000, headers = {}, ...rest } = options;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeout);

  try {
    logger.debug(`[HttpClient] GET ${url}`);

    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'Accept': 'application/json',
        ...headers
      },
      signal: controller.signal,
      ...rest
    });

    const status = response.status;
    const responseHeaders = response.headers;

    if (!response.ok) {
      const errorBody = await response.text().catch(() => '');
      const error = new Error(`HTTP ${status}: ${response.statusText}`);
      error.status = status;
      error.body = errorBody;
      throw error;
    }

    const data = await response.json();
    return { data, status, headers: responseHeaders };

  } catch (err) {
    if (err.name === 'AbortError') {
      const timeoutError = new Error(`Request timed out after ${timeout}ms: ${url}`);
      timeoutError.status = 408;
      throw timeoutError;
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }
}

module.exports = { get };
