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
/**
 * logger.js
 * Unified logging interface that adapts to development and production (Vercel) environments.
 * 
 * @module logger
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
 * Returns true when KV credentials (URL and Token) are available.
 * 
 * @returns {boolean} True if configured.
 */
function isConfigured() {
  return !!(KV_URL && KV_TOKEN);
}

/**
 * Executes multiple Redis commands in a single HTTP request via the /pipeline endpoint.
 * Returns an array of results. Throws on network or API error.
 * 
 * @param {Array<Array<string>>} commands - Array of command arrays, e.g. [['GET', 'a'], ['GET', 'b']].
 * @param {number} [retries=0] - Number of retries on failure.
 * @returns {Promise<Array<Object>>} Results from each command in the pipeline.
 * @throws {Error} If credentials missing, request fails, or status not 200.
 * @async
 */
async function pipeline(commands, retries = 0) {
  if (!isConfigured()) {
    throw new Error('KV Store not configured (missing URL or Token)');
  }

  // Upstash Pipeline endpoint is /pipeline
  const pipelineUrl = `${KV_URL}/pipeline`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 5000); // 5s Timeout (V4.2 Optimized)

  try {
    const res = await fetch(pipelineUrl, {
      method: 'POST',
      headers: { Authorization: `Bearer ${KV_TOKEN}` },
      body: JSON.stringify(commands),
      signal: controller.signal
    });

    clearTimeout(timeoutId);

    if (!res.ok) {
      if (retries > 0) {
        logger.warn(`[KVStore] Pipeline failed (${res.status}). Retrying...`);
        return pipeline(commands, retries - 1);
      }
      throw new Error(`KV Pipeline API Error: HTTP ${res.status}`);
    }

    return await res.json();
  } catch (err) {
    clearTimeout(timeoutId);
    if (retries > 0) {
      logger.warn('[KVStore] Pipeline network error. Retrying...');
      return pipeline(commands, retries - 1);
    }
    throw err;
  }
}

/**
 * Executes a raw Redis command against the Vercel KV REST API.
 * Returns the "result" property from the Upstash response body directly.
 * Throws on network or API error.
 *
 * @param {Array<string>} cmd - Redis command array, e.g. ['GET', 'mykey'].
 * @param {number} [retries=0] - Number of retries on failure.
 * @returns {Promise<any>} The "result" field from the response.
 * @throws {Error} If credentials missing, request fails, or timeout occurs.
 * @async
 */
async function run(cmd, retries = 0) {
  if (!isConfigured()) {
    throw new Error('KV Store not configured (missing URL or Token)');
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 5000); // 5s Timeout for reliability (V4.2 Optimized)

  try {
    const res = await fetch(KV_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${KV_TOKEN}` },
      body: JSON.stringify(cmd),
      signal: controller.signal
    });

    clearTimeout(timeoutId);

    if (!res.ok) {
      if (retries > 0) {
        logger.warn(`[KVStore] ${cmd[0]} failed (${res.status}). Retrying...`);
        return run(cmd, retries - 1);
      }
      let errorMsg = `HTTP ${res.status}`;
      try {
        const details = await res.json();
        if (details.error) errorMsg += `: ${details.error}`;
      } catch { }
      throw new Error(`KV API Error: ${errorMsg}`);
    }

    const { result } = await res.json();
    return result;
  } catch (err) {
    clearTimeout(timeoutId);
    if (retries > 0) {
      logger.warn(`[KVStore] ${cmd[0]} network error/timeout (${err.message}). Retrying...`);
      return run(cmd, retries - 1);
    }
    if (err.name === 'AbortError') throw new Error('KV Request Timeout (5s exceeded)');
    throw new Error(`KV Network Failure: ${err.message}`);
  }
}

/**
 * Gets a value from KV by key.
 * 
 * @param {string} key - The Redis key.
 * @param {number} [retries=0] - Number of retries on failure.
 * @returns {Promise<any|null>} The value associated with the key, or null.
 * @async
 */
async function get(key, retries = 0) {
  const result = await run(['GET', key], retries);
  const resultType = typeof result;
  const preview = result == null ? 'null' : resultType === 'string' ? result.slice(0, 80) : JSON.stringify(result).slice(0, 80);
  logger.info(`[KVStore] GET '${key}' -> type: ${resultType} | preview: ${preview}`);
  return result ?? null;
}

/**
 * Sets a value in KV. Objects are JSON-serialized automatically.
 * 
 * @param {string} key - The Redis key.
 * @param {any} value - The value to store.
 * @returns {Promise<any>} Upstash result.
 * @async
 */
async function set(key, value) {
  const serialized = typeof value === 'string' ? value : JSON.stringify(value);
  return run(['SET', key, serialized]);
}

/**
 * Deletes a value from KV by key.
 * 
 * @param {string} key - The Redis key to delete.
 * @returns {Promise<any>} Upstash result.
 * @async
 */
async function del(key) {
  return run(['DEL', key]);
}

// --- Specific Command Helpers (Consistent with V4.2 Protocol) ---
/**
 * Converts a flat Redis array [key1, val1, key2, val2] into a JS object.
 * Vercel KV REST response results are often flat arrays.
 */
function redisArrayToObject(arr) {
  if (!Array.isArray(arr)) return arr || {};
  const obj = {};
  for (let i = 0; i < arr.length; i += 2) {
    if (typeof arr[i] !== 'undefined' && typeof arr[i + 1] !== 'undefined') {
      obj[arr[i]] = arr[i + 1];
    }
  }
  return obj;
}

async function zadd(key, score, member) { return run(['ZADD', key, score.toString(), member]); }
async function zscore(key, member) { return run(['ZSCORE', key, member]); }
async function zrem(key, member) { return run(['ZREM', key, member]); }
async function zcount(key, min, max) { return run(['ZCOUNT', key, min.toString(), max.toString()]); }
async function zrange(key, start, stop) { return run(['ZRANGE', key, start.toString(), stop.toString()]); }
async function zremrangebyscore(key, min, max) { return run(['ZREMRANGEBYSCORE', key, min.toString(), max.toString()]); }
async function sismember(key, member) { return run(['SISMEMBER', key, member]); }
async function sadd(key, member) { return run(['SADD', key, member]); }
async function smembers(key) { return run(['SMEMBERS', key]); }
async function hgetall(key) { 
  const res = await run(['HGETALL', key]);
  return redisArrayToObject(res);
}
async function hget(key, field) { return run(['HGET', key, field]); }
async function hincrby(key, field, increment) { return run(['HINCRBY', key, field, increment.toString()]); }
async function hset(key, field, val) { return run(['HSET', key, field, val.toString()]); }

module.exports = { 
  isConfigured, 
  run, 
  get, 
  set, 
  del, 
  pipeline, 
  zadd, 
  zscore, 
  zrem, 
  zcount, 
  zrange, 
  zremrangebyscore, 
  sismember, 
  sadd, 
  smembers, 
  hgetall, 
  hget,
  hincrby, 
  hset, 
  redisArrayToObject 
};
