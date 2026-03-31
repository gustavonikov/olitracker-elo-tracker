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
      'User-Agent': process.env.SCRAPER_UA || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7',
      'Accept-Language': 'en-US,en;q=0.9',
      'Accept-Encoding': 'gzip, deflate, br',
      'Cache-Control': 'no-cache',
      'Pragma': 'no-cache',
      'Referer': 'https://olitracker.com/',
      'Connection': 'keep-alive',
      'Upgrade-Insecure-Requests': '1',
      'sec-ch-ua': '"Chromium";v="122", "Not(A:Brand";v="24", "Google Chrome";v="122"',
      'sec-ch-ua-mobile': '?0',
      'sec-ch-ua-platform': '"Windows"',
      'sec-fetch-dest': 'document',
      'sec-fetch-mode': 'navigate',
      'sec-fetch-site': 'same-origin',
      'sec-fetch-user': '?1',
      'Cookie': process.env.SCRAPER_COOKIE || 'cf_clearance=yrzt0QSTBlIKwoBtp5HfKwX92EtwuoixzwYjlRrTHAU-1774967459-1.2.1.1-W__.zeKb7ImPX3Am2jmd.PWa.MzCtshw1s57UFlKtvdbzlL4xuY_ciYI0iRUYYjv1mjMZyKA29ciW4QlCJYroN1hmCOiMF3M2Ib1VUj8du22VjH7AzKUt3vJ7R9BhC_NcR6P7tLuRMFOjiInVeMmEn0zkdC2v5b1r.7zXp25e3K2guXRgvTsbxDpMM8vR5t.sYWK3S_0NP94n0ixodLI40_.DVwxCRrDsxE1BQfIwxo'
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
    PASSIVE_REFRESH_THRESHOLD: 30 * 60 * 1000, // 30 minutes
    SEARCH_RESULT_TTL: 15 * 1000,               // 15 seconds (Global cache for Dashboard/Overlay)
    FORCE_REFRERH_THRESHOLD: 60 * 60 * 1000    // 1 hour
  }
};

module.exports = CONFIG;
