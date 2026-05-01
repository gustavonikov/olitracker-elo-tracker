// Lazy-loaded instance of got-scraping (ESM module in a CJS project)
let gotScrapingInstance;

const CONFIG = require('../../config/config');
const Utils = require('../../utils/utils');
const AppError = require('../../utils/AppError');
const logger = require('../../utils/logger');
const { notifyCloudflareBlock } = require('../../utils/discordNotifier');

/**
 * Lazy-loads the got-scraping v4 ESM module into our CommonJS project.
 * Cached after first load to avoid repeated dynamic imports.
 *
 * @returns {Promise<Function>} The got-scraping function instance.
 * @async
 */
async function getGotScraping() {
  if (!gotScrapingInstance) {
    const { gotScraping } = await import('got-scraping');
    gotScrapingInstance = gotScraping;
  }
  return gotScrapingInstance;
}

/**
 * INTERNAL USE ONLY (Testing): Overrides the got-scraping instance.
 * Kept here so the test suite (__injectMockInstance) continues to work.
 *
 * @param {Function} instance - The mock instance to inject.
 * @returns {void}
 */
function __injectMockInstance(instance) {
  gotScrapingInstance = instance;
}

/**
 * Picks a random browser profile from the pool for got-scraping's native fingerprinting.
 * Delegates UA + header + TLS generation to got-scraping, ensuring a fully consistent fingerprint.
 *
 * @returns {{ name: string, minVersion: number, maxVersion?: number }} Browser profile configuration.
 */
function getRandomBrowserProfile() {
  const pool = CONFIG.SCRAPER.BROWSER_POOL || [];
  return pool[Math.floor(Math.random() * pool.length)] || { name: 'chrome', minVersion: 140 };
}

/**
 * Returns a jittered delay to prevent robotic retry patterns.
 * e.g. 2000ms base → something between ~1800ms and ~2600ms.
 * @returns {number} Delay in milliseconds.
 */
function getJitteredDelay() {
  const base = CONFIG.SCRAPER.RETRY_DELAY;
  const variance = Math.floor(Math.random() * 800) - 200;
  return Math.max(1000, base + variance);
}

/**
 * Inspects an HTML response for Cloudflare block signals and throws AppError(403) if detected.
 * Fires a Discord alert before throwing. Centralizes the anti-bot detection logic
 * shared between fetchPlayerPage and fetchLeaderboardPage.
 *
 * @param {string} html - Raw HTML body to inspect.
 * @param {string} target - Alert identifier (e.g., username or 'leaderboard').
 * @param {number} [statusCode] - HTTP status code for the detail field.
 * @throws {AppError} 403 if any Cloudflare block signal is detected.
 */
function assertNotCloudflareBlocked(html, target, statusCode) {
  const $ = require('cheerio').load(html);
  const pageTitle = $('title').text().trim();

  if (pageTitle.toLowerCase().includes('moment') || pageTitle.toLowerCase().includes('cloudflare') || pageTitle.toLowerCase().includes('momento')) {
    logger.warn(`[ScraperFetcher] 🚨 Cloudflare challenge detected for ${target}: ${pageTitle}`);
    notifyCloudflareBlock({ username: target, reason: 'challenge-title', detail: pageTitle });
    throw new AppError(403, 'Cloudflare challenge detected.');
  }

  const isCloudflare = html.includes('cf-browser-verification')
    || html.includes('Checking your browser')
    || html.includes('challenges.cloudflare.com');
  const isAccessDenied = html.includes('Access Denied') || html.includes('403 Forbidden');

  if (isCloudflare || isAccessDenied) {
    const reason = isCloudflare ? 'cloudflare-body-strings' : 'access-denied';
    logger.warn(`[ScraperFetcher] 🛡️ Anti-bot challenge detected for ${target}. Status: ${statusCode}`);
    notifyCloudflareBlock({ username: target, reason, detail: `HTTP ${statusCode}` });
    throw new AppError(403, 'Anti-bot challenge detected.');
  }
}

/**
 * Performs the HTTP request for a specific player's stats page.
 * Handles retries with jittered delays and detects redirect + anti-bot responses.
 *
 * @param {string} username - The player's username.
 * @param {string|null} [existingCookies=null] - Optional cookies for session simulation.
 * @returns {Promise<{ html: string, finalUrl: string, cookies: string[]|null }>}
 * @throws {AppError} Throws with status 403 on anti-bot challenge or redirect (player not found/blocked).
 * @async
 */
async function fetchPlayerPage(username, existingCookies = null) {
  const url = `${CONFIG.URLS.PLAYER_STATS}${encodeURIComponent(username)}${CONFIG.URLS.PLAYER_QUERY}`;
  const gotScraping = await getGotScraping();

  let response;
  for (let attempt = 1; attempt <= CONFIG.SCRAPER.RETRIES; attempt++) {
    try {
      const browser = getRandomBrowserProfile();

      const options = {
        url,
        headerGeneratorOptions: {
          browsers: [browser],
          operatingSystems: ['windows'],
          locales: ['en-US', 'en']
        },
        headers: {
          ...CONFIG.SCRAPER.BASE_HEADERS
        },
        timeout: { request: CONFIG.SCRAPER.TIMEOUT },
        retry: { limit: 0 } // Retries are handled manually with jittered delay
      };

      // Inject existing cookies if provided (Simulates Refresh)
      if (existingCookies) {
        options.headers.cookie = existingCookies;
      }

      response = await gotScraping(options);
      break;
    } catch (err) {
      if (attempt === CONFIG.SCRAPER.RETRIES) {
        logger.error(`[ScraperFetcher] All ${CONFIG.SCRAPER.RETRIES} attempts failed for ${username}.`);
        throw err;
      }
      const delay = getJitteredDelay();
      logger.info(`[ScraperFetcher] Attempt ${attempt} failed. Retrying in ${Math.round(delay)}ms...`);
      await Utils.sleep(delay);
    }
  }

  // Detect redirect to home or login (player not found or IP block)
  const finalUrl = response.url || url;
  const isRedirected = !finalUrl.toLowerCase().includes('/stats/');
  if (isRedirected) {
    logger.warn(`[ScraperFetcher] 🛡️ Redirect detected for ${username}. Final URL: ${finalUrl}`);
    notifyCloudflareBlock({ username, reason: 'redirect', detail: finalUrl });
    throw new AppError(403, `Account "${username}" not found or request blocked.`);
  }

  const html = response.body;
  assertNotCloudflareBlocked(html, username, response.statusCode);

  // Extract cookies to return them for session persistence
  const setCookie = response.headers ? response.headers['set-cookie'] : null;

  return { html, finalUrl, cookies: setCookie };
}

/**
 * Performs the HTTP request for the global top-players leaderboard page.
 *
 * @returns {Promise<{ html: string }>} Object containing the raw HTML list.
 * @throws {AppError} Throws if the request fails, returns an empty body, or a block is detected.
 * @async
 */
async function fetchLeaderboardPage() {
  const gotScraping = await getGotScraping();
  const browser = getRandomBrowserProfile();

  const response = await gotScraping({
    url: CONFIG.URLS.LEADERBOARD,
    timeout: { request: CONFIG.SCRAPER.TIMEOUT },
    retry: { limit: 1, errorCodes: ['PARSE_ERROR', 'ECONNRESET'] },
    headerGeneratorOptions: {
      browsers: [browser],
      operatingSystems: ['windows'],
      locales: ['en-US', 'en']
    },
    headers: CONFIG.SCRAPER.BASE_HEADERS
  });

  if (!response.body) {
    throw new Error('[ScraperFetcher] Empty response from leaderboard page.');
  }

  const html = response.body;
  assertNotCloudflareBlocked(html, 'leaderboard', response.statusCode);

  return { html };
}

module.exports = {
  fetchPlayerPage,
  fetchLeaderboardPage,
  __injectMockInstance
};
