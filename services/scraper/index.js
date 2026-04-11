/**
 * Scraper — Facade / Orchestrator
 *
 * Coordinates the three specialized modules:
 *   1. ScraperFetcher    → HTTP requests (got-scraping, retries, anti-bot detection)
 *   2. ScraperParser     → DOM parsing (Cheerio, regex extraction)
 *   3. ScraperTransformer → ELO calculations (deltas, chips, progression)
 *
 * Importable via require('./scraper') or require('./services/scraper').
 */

const fetcher     = require('./scraperFetcher');
const parser      = require('./scraperParser');
const transformer = require('./scraperTransformer');
const statsService = require('../statsService');
const logger = require('../../utils/logger');

/**
 * INTERNAL USE ONLY (Testing): Forwards mock injection to the fetcher.
 * Keeps backward-compatibility with the existing test suite.
 * 
 * @param {Function} instance - The mock instance to inject.
 * @returns {void}
 */
function __injectMockInstance(instance) {
  fetcher.__injectMockInstance(instance);
}

/**
 * Scrapes the leaderboard for top players names.
 * 
 * @param {string} [source='cron'] - The origin of the request (e.g., 'cron', 'boot', 'manual').
 * @returns {Promise<Array<{ rank: number, name: string, elo: number }>>} Array of top 100 players.
 * @async
 */
async function scrapeTopPlayers(source = 'cron') {
  try {
    const { html } = await fetcher.fetchLeaderboardPage();
    await statsService.recordScrape(source, 'leaderboard');
    return parser.parseLeaderboardPage(html);
  } catch (err) {
    if (err.response) {
      logger.error(`[!] Leaderboard scrape failed with status ${err.response.statusCode}`);
      if (err.response.statusCode === 403) logger.error('[!] Possible IP Block (403 Forbidden).');
    } else {
      logger.error(`[!] Leaderboard scrape failed: ${err.message}`);
    }
    throw err;
  }
}

/**
 * Scrapes a specific player's ELO data and match history.
 * 
 * @param {string} username - The epic username of the player.
 * @param {string} [source='web'] - The origin of the request (e.g., 'overlay', 'lookup', 'admin').
 * @returns {Promise<Object>} Transformed player data object.
 * @async
 */
async function scrapePlayerElo(username, source = 'web') {
  const { html, finalUrl } = await fetcher.fetchPlayerPage(username);
  await statsService.recordScrape(source, 'player', username);
  const parsed = parser.parsePlayerPage(html, username);
  return transformer.transformPlayerData({ ...parsed, url: finalUrl });
}

module.exports = {
  scrapeTopPlayers,
  scrapePlayerElo,
  __injectMockInstance
};
