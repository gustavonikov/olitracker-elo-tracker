/**
 * Centralized configuration for the Oli Tracker application.
 * All magic numbers, URLs, and headers should live here for easy maintenance.
 */

const CONFIG = {
  // --- BASE PATHS ---
  URLS: {
    LEADERBOARD: 'https://olitracker.com/ranked/battle-royale',
    PLAYER_STATS: 'https://olitracker.com/stats/', // Suffixed with username
    PLAYER_QUERY: '?timestamp=daily&group=ranked',
    OLI_API_BASE: 'https://olitracker.com/api'   // Official JSON API base
  },

  // --- NETWORK SETTINGS ---
  SCRAPER: {
    TIMEOUT: 15000,
    RETRIES: 3,
    RETRY_DELAY: 2000,

    // Rate limiting — source-aware gaps between consecutive data fetches:
    // API_MIN_GAP: 10s  (Oli Tracker's own endpoint, minimal courtesy delay)
    // SCRAPER_MIN_GAP: 25s (external scraping, Cloudflare anti-ban)
    // Floor: 8s hard-coded in controller ignores values below 8000ms.
    // Note: setting api.min=0 triggers full hibernation mode, not fast polling.
    API_MIN_GAP: 10,                // SECONDS
    SCRAPER_MIN_GAP: 25,           // SECONDS

    // Site-specific headers only. Browser fingerprint (UA, Accept, sec-ch-ua, etc)
    // is handled natively by got-scraping's headerGeneratorOptions.
    BASE_HEADERS: {
      'Referer': 'https://olitracker.com/',
      'Cookie': process.env.SCRAPER_COOKIE || ''
    },

    // Browser pool for got-scraping's headerGeneratorOptions
    // Each entry maps to a consistent fingerprint (UA + headers + TLS) generated internally.
    BROWSER_POOL: [
      { name: 'chrome', minVersion: 140, maxVersion: 148 },
      { name: 'firefox', minVersion: 130, maxVersion: 140 },
      { name: 'edge', minVersion: 140, maxVersion: 148 }
    ]
  },

  // --- CACHE THRESHOLDS (ms) ---
  CACHE: {
    SEARCH_RESULT_TTL: 7 * 1000,                // 7 sec    (Fast Response for Humans) [RAM — playerService]
    OVERLAY_CACHE_TTL: 30 * 1000,              // 30 sec    (Stealth for Streamers) [RAM — playerService]
    ADMIN_CONFIG_CACHE_TTL: 5 * 60 * 1000,     // 5 min    (Overlay admin settings — warm instance optimization) [RAM — adminService]
    LEADERBOARD_RAM_TTL: 5 * 60 * 1000,        // 5 min    (Leaderboard snapshot — warm instance reload from KV) [RAM — leaderboardService]
    INITIAL_BOOT_THRESHOLD: 2 * 60 * 60 * 1000 // 2 hours  (Initial refresh if KV is empty on first deploy) [RAM — leaderboardService]
  },

  // --- OVERLAY DYNAMIC VALVE (Two-Valve System V2) ---
  OVERLAY: {
    // API Valve defaults — Oli Tracker's own JSON API (aggressive, low latency)
    API_MIN_REFRESH: 8 * 1000,          // 8s minimum polling interval
    API_MAX_REFRESH: 30 * 1000,         // 30s maximum polling interval

    // Scraper Valve defaults — external HTML scraping (conservative, anti-Cloudflare)
    SCRAPER_MIN_REFRESH: 30 * 1000,     // 30s minimum polling interval
    SCRAPER_MAX_REFRESH: 110 * 1000,    // 110s maximum polling interval

    STAGNATION_LIMIT: 45 * 60 * 1000,     // 45 mins before hibernation
    HIBERNATION_INTERVAL: 10 * 60 * 1000,  // 10 mins when stagnant
    POST_CHANGE_COOLDOWN: 5 * 60 * 1000,   // 5 mins stretch after ELO change

    // Global Concurrency Throttling Rules
    CLEANUP_PROBABILITY: 0.2,   // 20% chance to run a cleanup command on the Redis ZSET
    CONCURRENCY_STEP: 0.3,      // Multiplier increase per extra player
    CONCURRENCY_WINDOW: 300,    // SECONDS to consider a player "active"
    CONCURRENCY_CACHE_TTL: 300 * 1000 // How long to cache the count in memory
  },

  // --- SECURITY & CIRCUIT BREAKER ---
  SECURITY: {
    BURST_WINDOW_MS: 5 * 60 * 1000,       // 5 min  — window for burst error detection
    LOCKDOWN_DURATION_MS: 30 * 60 * 1000  // 30 min — cooldown after circuit breaker trips
  },

  // --- TELEMETRY (Admin-only counters) ---
  // Set TELEMETRY_ENABLED=false (Vercel env) to skip admin dashboard counters in recordDataFetch
  // and save ~5-6 Redis commands per fetch. Lockdown error logging (recordError) is NOT affected.
  TELEMETRY: {
    ENABLED: process.env.TELEMETRY_ENABLED !== 'false'
  },

  // --- AUTHENTICATION & SESSIONS ---
  AUTH: {
    SESSION_BROWSER: 30 * 24 * 60 * 60 * 1000, // 30 days (cookie maxAge, in ms)
    SESSION_OVERLAY: '365d'                      // 1 year (jsonwebtoken expiresIn string)
  }
};

module.exports = CONFIG;
