/**
 * KVStore — Unified Vercel KV (Upstash Redis REST) client.
 *
 * Consolidates credential resolution that was duplicated across
 * leaderboardService.js and statsService.js into a single source of truth.
 *
 * Credential priority:
 *   1. KV_REST_API_URL / KV_REST_API_TOKEN  (Vercel native binding)
 *   2. REDIS_REST_API_URL / REDIS_REST_API_TOKEN  (Upstash alternative names)
 *   3. REDIS_URL  (connection string — auto-parsed for REST endpoint)
 */
const logger = require('./logger');

let KV_URL   = process.env.KV_REST_API_URL   || process.env.REDIS_REST_API_URL;
let KV_TOKEN = process.env.KV_REST_API_TOKEN  || process.env.REDIS_REST_API_TOKEN;

// Auto-parse REDIS_URL connection string if REST variables are absent
if (!KV_URL && process.env.REDIS_URL) {
  try {
    const parsed = new URL(process.env.REDIS_URL);
    KV_URL   = `https://${parsed.hostname}`;
    KV_TOKEN = parsed.password;
    logger.info(`[KVStore] Auto-configured REST via REDIS_URL. Host: ${parsed.hostname}`);
  } catch (err) {
    logger.warn(`[KVStore] Failed to auto-parse REDIS_URL: ${err.message}`);
  }
}

logger.info(`[LeaderboardService] Storage Configuration Detected: URL=${KV_URL ? 'YES' : 'NO'}, TOKEN=${KV_TOKEN ? 'YES' : 'NO'}`);

/**
 * Returns true when KV credentials are available.
 * @returns {boolean}
 */
function isConfigured() {
  return !!(KV_URL && KV_TOKEN);
}

/**
 * Executes a raw Redis command against Vercel KV REST API.
 * Returns the fetch Response object or null on failure.
 *
 * @param {Array} cmd - Redis command array, e.g. ['GET', 'mykey'].
 * @returns {Promise<Response|null>}
 */
async function run(cmd) {
  if (!isConfigured()) return null;
  return fetch(KV_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${KV_TOKEN}` },
    body: JSON.stringify(cmd)
  }).catch(() => null);
}

/**
 * Gets a value from KV by key.
 * Returns the raw `result` from the Upstash response body.
 *
 * @param {string} key
 * @returns {Promise<string|Object|null>}
 */
async function get(key) {
  const res = await run(['GET', key]);
  if (!res) {
    logger.warn(`[KVStore] GET '${key}': fetch response was null (network error or credentials invalid)`);
    return null;
  }

  const json = await res.json();
  const { result } = json;

  const resultType = typeof result;
  const preview = result == null
    ? 'null'
    : resultType === 'string'
      ? result.slice(0, 120)
      : JSON.stringify(result).slice(0, 120);

  logger.info(`[KVStore] GET '${key}' → HTTP ${res.status} | type: ${resultType} | preview: ${preview}`);

  return result ?? null;
}

/**
 * Sets a value in KV. Objects are JSON-serialized automatically.
 * Returns the result string from Upstash (e.g. 'OK') or null on failure.
 *
 * @param {string} key
 * @param {string|Object} value
 * @returns {Promise<string|null>}
 */
async function set(key, value) {
  const serialized = typeof value === 'string' ? value : JSON.stringify(value);
  const res = await run(['SET', key, serialized]);
  if (!res) return null;
  const json = await res.json();
  return json.result ?? null;
}

module.exports = { isConfigured, run, get, set };
