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
 * Executes multiple Redis commands in a single HTTP request via the /pipeline endpoint.
 * Returns an array of results. Throws on network or API error.
 * 
 * @param {Array<Array>} commands - Array of command arrays, e.g. [['GET', 'a'], ['GET', 'b']].
 * @param {number} [retries=0] - Number of retries on failure.
 * @returns {Promise<Array>} Results from each command in the pipeline.
 * @throws {Error} If credentials missing, request fails, or status not 200.
 */
async function pipeline(commands, retries = 0) {
  if (!isConfigured()) {
    throw new Error('KV Store not configured (missing URL or Token)');
  }

  // Upstash Pipeline endpoint is /pipeline
  const pipelineUrl = `${KV_URL}/pipeline`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 2000); // Slightly longer for pipelines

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
 * Executes a raw Redis command against Vercel KV REST API.
 * Returns the fetch Response object. Throws on network or API error.
 *
 * @param {Array} cmd - Redis command array, e.g. ['GET', 'mykey'].
 * @param {number} [retries=0] - Number of retries on failure.
 * @returns {Promise<Response>}
 * @throws {Error} If credentials missing, request fails, or status not 2xx.
 */
async function run(cmd, retries = 0) {
  if (!isConfigured()) {
    throw new Error('KV Store not configured (missing URL or Token)');
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 1500);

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

    return res;
  } catch (err) {
    clearTimeout(timeoutId);
    if (retries > 0) {
      logger.warn(`[KVStore] ${cmd[0]} network error/timeout. Retrying...`);
      return run(cmd, retries - 1);
    }
    if (err.name === 'AbortError') throw new Error('KV Request Timeout (1.5s exceeded)');
    throw new Error(`KV Network Failure: ${err.message}`);
  }
}

/**
 * Gets a value from KV by key.
 * Returns the raw `result` from the Upstash response body, or null if key does not exist.
 *
 * @param {string} key
 * @param {number} [retries=0] - Number of retries on failure.
 * @returns {Promise<string|Object|null>}
 */
async function get(key, retries = 0) {
  try {
    const res = await run(['GET', key], retries);
    const json = await res.json();
    const { result } = json;

    const resultType = typeof result;
    const preview = result == null
      ? 'null'
      : resultType === 'string'
        ? result.slice(0, 120)
        : JSON.stringify(result).slice(0, 120);

    logger.info(`[KVStore] GET '${key}' → HTTP 200 | type: ${resultType} | preview: ${preview}`);

    return result ?? null;
  } catch (err) {
    logger.error(`[KVStore] GET '${key}' FAILED: ${err.message}`);
    throw err; // Propagate to caller so they know it's a technical failure
  }
}

/**
 * Sets a value in KV. Objects are JSON-serialized automatically.
 * Returns the result string from Upstash (e.g. 'OK').
 *
 * @param {string} key
 * @param {string|Object} value
 * @returns {Promise<string>}
 */
async function set(key, value) {
  try {
    const serialized = typeof value === 'string' ? value : JSON.stringify(value);
    const res = await run(['SET', key, serialized]);
    const json = await res.json();
    return json.result ?? 'OK';
  } catch (err) {
    logger.error(`[KVStore] SET '${key}' FAILED: ${err.message}`);
    throw err;
  }
}

/**
 * Deletes a value from KV by key.
 * @param {string} key 
 * @returns {Promise<number>} Number of keys deleted (usually 1 or 0).
 */
async function del(key) {
  try {
    const res = await run(['DEL', key]);
    const json = await res.json();
    return json.result ?? 0;
  } catch (err) {
    logger.error(`[KVStore] DEL '${key}' FAILED: ${err.message}`);
    throw err; 
  }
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
async function hincrby(key, field, increment) { return run(['HINCRBY', key, field, increment.toString()]); }
async function hset(key, field, val) { return run(['HSET', key, field, val.toString()]); }

module.exports = { isConfigured, run, get, set, del, pipeline, zadd, zscore, zrem, zcount, zrange, zremrangebyscore, sismember, sadd, smembers, hincrby, hset };
