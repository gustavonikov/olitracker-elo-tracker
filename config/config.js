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
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
      'Cache-Control': 'no-cache',
      'Pragma': 'no-cache',
      'Referer': 'https://olitracker.com/'
    }
  },

  // --- CACHE THRESHOLDS (ms) ---
  CACHE: {
    PASSIVE_REFRESH_THRESHOLD: 30 * 60 * 1000, // 30 minutes
    SEARCH_RESULT_TTL: 5 * 1000,               // 5 seconds for single player check
    FORCE_REFRERH_THRESHOLD: 60 * 60 * 1000    // 1 hour
  }
};

module.exports = CONFIG;
