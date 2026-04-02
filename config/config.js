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
    HEADERS: {
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7',
      'Accept-Language': 'en-US,en;q=0.9',
      'Accept-Encoding': 'gzip, deflate, br',
      'Referer': 'https://olitracker.com/',
      'Connection': 'keep-alive',
      'Upgrade-Insecure-Requests': '1',
      'Cookie': process.env.SCRAPER_COOKIE || '' 
    },
    USER_AGENTS: [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36',
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:123.0) Gecko/20100101 Firefox/123.0',
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36'
    ]
  },

  // --- CACHE THRESHOLDS (ms) ---
  CACHE: {
    CRON_INTERVAL: 10 * 60 * 1000,         // Target frequency (Sync with vercel.json)
    USER_TRIGGER_THRESHOLD: 60 * 60 * 1000, // 1 hour (Fallback: only triggers refresh if Cron fails)
    SEARCH_RESULT_TTL: 7 * 1000,           // 7 seconds (Fast Response for Humans)
    OVERLAY_CACHE_TTL: 30 * 1000,          // 30 seconds (Stealth for Streamers)
    INITIAL_BOOT_THRESHOLD: 2 * 60 * 60 * 1000 // 2h (Initial refresh on cold start if very old)
  },

  // --- OVERLAY DYNAMIC VALVE ---
  OVERLAY: {
    MIN_REFRESH: 50 * 1000, 
    MAX_REFRESH: 100 * 1000,
    STAGNATION_LIMIT: 45 * 60 * 1000, // 45 mins limit before hibernation
    HIBERNATION_INTERVAL: 10 * 60 * 1000 // 10 mins when stagnant
  }
};

module.exports = CONFIG;
