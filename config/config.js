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
      'Referer': 'https://olitracker.com/',
      'Cookie': 'cf_clearance=hR1FjDAmfC3UZpZocMkE9jqkqxp_uWQm64OiiIMEkGo-1773983405-1.2.1.1-psUfdc2EfuX0F1.ILFk21mcip_QG8dlBMdoC4d5voH5jTGCFrmlVzjYmpeUI_Cy9prDVS2QtvZ7tHckFoh.0fazhB.ZrwfHE_nwuKBDprhSDkUe8QExTa4gfIsHs8dmrfN_rpZ6815Q7Ay.8N2shNusJIy9aSrEYDHjLt.hmHxPkBU0FvtFneaUbaOgLKknDI1QAkhqqc5i8KfykxiX5eiXDvX8zVKxfuoio3S8vYy0'
    }
  },

  // --- CACHE THRESHOLDS (ms) ---
  CACHE: {
    PASSIVE_REFRESH_THRESHOLD: 30 * 60 * 1000, // 30 minutes
    SEARCH_RESULT_TTL: 15 * 1000,               // 15 seconds (Global cache for Dashboard/Overlay)
    FORCE_REFRERH_THRESHOLD: 60 * 60 * 1000    // 1 hour
  }
};

module.exports = CONFIG;
