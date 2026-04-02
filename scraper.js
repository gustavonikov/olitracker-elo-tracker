/**
 * Scraper — Facade / Orchestrator
 *
 * Coordinates the three specialized modules:
 *   1. ScraperFetcher    → HTTP requests (got-scraping, retries, anti-bot detection)
 *   2. ScraperParser     → DOM parsing (Cheerio, regex extraction)
 *   3. ScraperTransformer → ELO calculations (deltas, chips, progression)
 *
 * External API is unchanged — callers (playerService, leaderboardService, tests) 
 * require this file exactly as before.
 */

const fetcher     = require('./services/scraper/scraperFetcher');
const parser      = require('./services/scraper/scraperParser');
const transformer = require('./services/scraper/scraperTransformer');
const statsService = require('./services/statsService');

/**
 * INTERNAL USE ONLY (Testing): Forwards mock injection to the fetcher.
 * Keeps backward-compatibility with the existing test suite.
 * @param {Function} instance
 */
function __injectMockInstance(instance) {
  fetcher.__injectMockInstance(instance);
}

/**
 * Scrapes the leaderboard for top players names.
 * @param {string} [source='cron'] - The origin of the request.
 * @returns {Promise<Array<{ rank: number, name: string, elo: number }>>}
 */
async function scrapeTopPlayers(source = 'cron') {
  try {
    const { html } = await fetcher.fetchLeaderboardPage();

    // Telemetry: Record successful scrape
    await statsService.recordScrape(source, 'leaderboard');

    return parser.parseLeaderboardPage(html);
  } catch (err) {
    if (err.response) {
      console.error(`[!] Leaderboard scrape failed with status ${err.response.statusCode}`);
      if (err.response.statusCode === 403) console.error('[!] Possible IP Block (403 Forbidden).');
    } else {
      console.error('[!] Leaderboard scrape failed:', err.message);
    }
    throw err;
  }
}

/**
 * Scrapes a specific player's ELO data and match history.
 * @param {string} username
 * @param {string} [source='web'] - The origin of the request (e.g. 'overlay', 'lookup').
 * @returns {Promise<Object>}
 */
async function scrapePlayerElo(username, source = 'web') {
  const { html, finalUrl } = await fetcher.fetchPlayerPage(username);

  // Telemetry: Record successful scrape
  await statsService.recordScrape(source, 'player', username);

  const parsed = parser.parsePlayerPage(html, username);
  return transformer.transformPlayerData({ ...parsed, url: finalUrl });
}

module.exports = {
  scrapeTopPlayers,
  scrapePlayerElo,
  __injectMockInstance
};
