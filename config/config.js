/**
 * Centralized configuration for the Oli Tracker application.
 * All magic numbers, URLs, and headers should live here for easy maintenance.
 */

const CONFIG = {
  // --- BASE PATHS ---
  URLS: {
    LEADERBOARD: 'https://olitracker.com/ranked/battle-royale',
    PLAYER_STATS: 'https://olitracker.com/stats/', // Suffixed with username
    PLAYER_QUERY: '?timestamp=daily&group=ranked'
  },

  // --- NETWORK SETTINGS ---
  SCRAPER: {
    TIMEOUT: 15000,
    RETRIES: 3,
    RETRY_DELAY: 2000,

    // Site-specific headers only. Browser fingerprint (UA, Accept, sec-ch-ua, etc)
    // is handled natively by got-scraping's headerGeneratorOptions.
    BASE_HEADERS: {
      'Referer': 'https://olitracker.com/',
      'Cookie': process.env.SCRAPER_COOKIE || ''
    },

    // Browser pool for got-scraping's headerGeneratorOptions
    // Each entry maps to a consistent fingerprint (UA + headers + TLS) generated internally.
    BROWSER_POOL: [
      { name: 'chrome', minVersion: 115, maxVersion: 122 },
      { name: 'firefox', minVersion: 115, maxVersion: 123 },
      { name: 'edge', minVersion: 115, maxVersion: 122 }
    ]
  },

  // --- CACHE THRESHOLDS (ms) ---
  CACHE: {
    USER_TRIGGER_THRESHOLD: 60 * 60 * 1000, // 1 hour (Fallback: only triggers refresh if Cron fails)
    SEARCH_RESULT_TTL: 7 * 1000,           // 7 seconds (Fast Response for Humans)
    OVERLAY_CACHE_TTL: 30 * 1000,          // 30 seconds (Stealth for Streamers)
    PLAYER_DATA_TTL: 30 * 1000,           // 2 minutes (Shared Cache between Vercel instances)
    INITIAL_BOOT_THRESHOLD: 2 * 60 * 60 * 1000 // 2h (Initial refresh on cold start if very old)
  },

  // --- OVERLAY DYNAMIC VALVE ---
  OVERLAY: {
    MIN_REFRESH: 40 * 1000,
    MAX_REFRESH: 90 * 1000,
    STAGNATION_LIMIT: 45 * 60 * 1000, // 45 mins limit before hibernation
    HIBERNATION_INTERVAL: 10 * 60 * 1000, // 10 mins when stagnant
    POST_CHANGE_COOLDOWN: 5 * 60 * 1000, // 5 mins stretch after ELO change detected

    // Global Stealth Settings
    STEALTH_GAP: 25,             // SECONDS: Minimum global safety window between any two requests
    CLEANUP_PROBABILITY: 0.2,    // 20% chance to run a cleanup command on the Redis ZSET

    // Concurrency Throttling Rules
    CONCURRENCY_STEP: 0.3,       // Multiplier increase per extra player
    CONCURRENCY_WINDOW: 300,     // SECONDS to consider a player "active" (increased for wide scaling)
    CONCURRENCY_CACHE_TTL: 300 * 1000 // How long to cache the count in memory
  },

  // --- AUTHENTICATION & SESSIONS ---
  AUTH: {
    SESSION_BROWSER: 30 * 24 * 60 * 60 * 1000, // 30 days
    SESSION_OVERLAY: 365 * 24 * 60 * 60 * 1000, // 365 days
    ALLOW_LEGACY_SIGNATURES: process.env.ALLOW_LEGACY_SIGNATURES === 'true' // 🛡️ Killswitch: Default False
  }
};

module.exports = CONFIG;
