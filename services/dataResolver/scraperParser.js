const cheerio = require('cheerio');
const logger = require('../../utils/logger');

const MATCH_ROW_RE = /\b(win|top|loss|grouped)-outlin(e|ee)\b/;
const MONTH_RE = /(Today|Yesterday|January|February|March|April|May|June|July|August|September|October|November|December)\s*(\d{1,2})?/i;
const BRAND_RE = /oli\s?tracker/i;

/**
 * Extracts the canonical username from the parsed page.
 * Priority: h2 tag > page title > original username fallback.
 *
 * @param {import('cheerio').CheerioAPI} $ - Cheerio instance.
 * @param {string} fallback - Original username used in the request.
 * @returns {string} The resolved canonical username.
 * @private
 */
function extractCanonicalUsername($, fallback) {
  const pageTitle = $('title').text() || '';
  const h2Name   = $('h2.text-3xl.font-bold').first().text().trim();

  let canonical = h2Name || fallback;

  if (!h2Name) {
    if (pageTitle.includes("'s")) {
      canonical = pageTitle.split("'s")[0].trim();
    } else if (pageTitle.includes('•')) {
      canonical = pageTitle.split('•')[0].trim();
    }
  }

  const isBrand = BRAND_RE.test(canonical) || canonical.length < 2;
  return isBrand ? fallback : canonical;
}

/**
 * Extracts the current rank and ELO from the page header section.
 * Skips match rows to avoid reading stale in-game data.
 *
 * @param {import('cheerio').CheerioAPI} $ - Cheerio instance.
 * @returns {{ headerRank: string|null, headerElo: number|null }} Object containing rank string and ELO number.
 * @private
 */
function extractHeaderInfo($) {
  let headerRank = null;
  let headerElo  = null;

  $('div').each((_, el) => {
    const $el = $(el);
    if ($el.hasClass('bg-base-600') || $el.closest('.bg-base-600').length) return;

    const text = $el.text().trim();
    if (text.match(/#\d+\s+[A-Za-z][A-Za-z ]*/) && !headerRank) {
      headerRank = text.match(/#\d+\s+[A-Za-z][A-Za-z ]*/)[0].trim();
    }
    const eloMatch = text.replace(/,/g, '').match(/\b(\d{3,6})\s+ELO\b/);
    if (eloMatch && !headerElo) {
      headerElo = parseInt(eloMatch[1], 10);
    }
    if (headerRank && headerElo) return false; // exit each early
  });

  return { headerRank, headerElo };
}

/**
 * Normalizes the match status string, appending the game mode when available.
 *
 * @param {string|null} rawStatus - The raw text from the status element.
 * @param {string|null} matchType - CSS class-derived type (win/top/loss).
 * @param {string} fullText - Full text of the match row element for mode extraction.
 * @returns {string|null} Normalized status string (e.g., "Victory (Duos)").
 * @private
 */
function resolveMatchStatus(rawStatus, matchType, fullText) {
  let finalStatus = (rawStatus && !rawStatus.toLowerCase().includes('match')) ? rawStatus : matchType;
  if (!finalStatus) return null;

  const modeM = fullText.match(/\b(Solo|Duos|Trios|Squads)\b/i);
  const mode  = modeM ? ` (${modeM[0]})` : '';

  if (finalStatus.toLowerCase().includes('victory')) return `Victory${mode}`;
  if (finalStatus.toLowerCase().includes('defeat'))  return `Defeat${mode}`;
  if (finalStatus.toLowerCase().includes('top')) {
    const topM = finalStatus.match(/Top\s+\d+/i);
    return (topM ? topM[0] : 'Top Placement') + mode;
  }
  return finalStatus;
}

/**
 * Parses the main match history from a player's stats page.
 * Produces raw day buckets with unprocessed match entries.
 *
 * @param {import('cheerio').CheerioAPI} $ - Cheerio instance.
 * @param {{ headerRank: string|null, headerElo: number|null }} headerInfo - Metadata from the header scan.
 * @returns {Array<Object>} Array of raw day bucket objects.
 * @private
 */
function extractDayBuckets($, { headerRank, headerElo }) {
  const dayBuckets = [{
    label: 'Live Session',
    entries: [],
    rank: headerRank,
    wins: null,
    winRate: null,
    totalMatches: null,
    currentElo: headerElo
  }];
  let currentBucket = dayBuckets[0];

  $('div.bg-base-600').each((_, el) => {
    const $el = $(el);
    const text = $el.text().trim();
    if (!text || text.includes('Reload')) return;

    const classes    = $el.attr('class') || '';
    const isMatchRow = MATCH_ROW_RE.test(classes) || text.includes(' ELO');
    const typeMatch  = classes.match(MATCH_ROW_RE);
    const matchType  = typeMatch ? typeMatch[1] : null;

    // --- Session Header Row ---
    if (!isMatchRow) {
      if (!text.includes('Session Recap')) return;

      const cleanText = text.replace(/\s+/g, ' ');
      const dateMatch = cleanText.match(MONTH_RE);
      let dayLabel = dateMatch ? dateMatch[0].trim() : `Session ${dayBuckets.length}`;

      // --- Normalize Relative Dates to Absolute ---
      const now = new Date();
      const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

      if (dayLabel.toLowerCase() === 'today') {
        dayLabel = `${months[now.getMonth()]} ${now.getDate()}`;
      } else if (dayLabel.toLowerCase() === 'yesterday') {
        const yesterday = new Date(now);
        yesterday.setDate(now.getDate() - 1);
        dayLabel = `${months[yesterday.getMonth()]} ${yesterday.getDate()}`;
      }

      dayLabel = dayLabel.replace(/ 0(\d)/, ' $1'); // Normalize: "April 01" → "April 1"

      const wrMatch      = cleanText.match(/Win Rate\s*[:|]?\s*([\d.]+%)/i) || cleanText.match(/\b([\d.]+%)\s+Win Rate\b/i);
      const winsMatch    = cleanText.match(/\bWins\s*[:|]?\s*(\d+)\b/i) || cleanText.match(/\b(\d+)\s+Wins?\b/i);
      const matchesMatch = cleanText.match(/\bMatches\s*[:|]?\s*(\d+)\b/i) || cleanText.match(/\b(\d+)\s+Matches?\b/i);

      if (currentBucket.entries.length > 0) {
        currentBucket = {
          label: dayLabel,
          entries: [],
          rank: null,
          wins: winsMatch    ? parseInt(winsMatch[1], 10)    : null,
          winRate: wrMatch   ? wrMatch[1]                     : null,
          totalMatches: matchesMatch ? parseInt(matchesMatch[1], 10) : null
        };
        dayBuckets.push(currentBucket);
      } else {
        currentBucket.label = dayLabel;
        if (wrMatch)      currentBucket.winRate      = wrMatch[1];
        if (winsMatch)    currentBucket.wins         = parseInt(winsMatch[1], 10);
        if (matchesMatch) currentBucket.totalMatches = parseInt(matchesMatch[1], 10);
      }
      return;
    }

    // --- Match Row ---
    const fullText  = $el.text().replace(/\s+/g, ' ').replace(/,/g, '').trim();
    // Improved rawStatus: find the div that contains actual status text (Victory, Top, etc.)
    // Skip divs that are just match counts or ELO displays
    let statusDiv = $el.find('div').filter((_, d) => {
      const t = $(d).text().toLowerCase();
      return !t.includes('match') && !t.includes('elo');
    }).first();

    if (!statusDiv.length) {
      statusDiv = $el.find('div').first();
    }
    const rawStatus = statusDiv.text().trim();
    const status    = resolveMatchStatus(rawStatus, matchType, fullText);

    const matchKills    = fullText.match(/\bKills\s+(\d+)\b/i);
    const matchOutlived = fullText.match(/\bOutlived\s+(\d+)\b/i);

    // Format A: "1234 ELO +56" (individual match with ELO delta)
    const eloSpan = $el.find('span').filter((__, s) =>
      /^\d+\s+ELO\s+[+-]\d+$/.test($(s).text().replace(/,/g, '').trim())
    ).first();

    if (eloSpan.length) {
      const eloText = eloSpan.text().replace(/,/g, '').trim();
      const m = eloText.match(/^(\d+)\s+ELO\s+[+-]\d+$/);
      if (m) {
        if (!currentBucket.rank) {
          const parent     = eloSpan.parent();
          const firstSpan  = parent.find('span').first();
          if (firstSpan.length && firstSpan.text().trim() !== eloText) {
            currentBucket.rank = firstSpan.text().trim();
          }
        }
        currentBucket.entries.push({
          elo: parseInt(m[1], 10), change: 0, raw: '0',
          kills: matchKills    ? parseInt(matchKills[1], 10)    : null,
          outlived: matchOutlived ? parseInt(matchOutlived[1], 10) : null,
          type: status
        });
        return;
      }
    }

    // Format B: "1234 ELO +56" (full-text fallback with explicit delta)
    const eloChangeMatch = fullText.match(/\b(\d{3,6})\s+ELO\s+([+-]\d+)\b/);
    if (eloChangeMatch) {
      if (!currentBucket.rank) {
        const rankMatch = fullText.match(/#\d+\s+\w+/);
        if (rankMatch) currentBucket.rank = rankMatch[0];
      }
      currentBucket.entries.push({
        elo: parseInt(eloChangeMatch[1], 10),
        change: parseInt(eloChangeMatch[2], 10),
        raw: eloChangeMatch[2],
        kills: matchKills    ? parseInt(matchKills[1], 10)    : null,
        outlived: matchOutlived ? parseInt(matchOutlived[1], 10) : null,
        type: status
      });
      return;
    }

    // Format C: "1234 ELO" only (grouped matches without explicit delta)
    const eloMatch = fullText.match(/\b(\d{3,6})\s+ELO\b/);
    if (eloMatch) {
      const countMatch   = fullText.match(/^(\d+)\s+Matches?\b/i);
      const groupedCount = countMatch ? parseInt(countMatch[1], 10) : 1;

      if (!currentBucket.rank) {
        const rankMatch = fullText.match(/#\d+\s+\w+/);
        if (rankMatch) currentBucket.rank = rankMatch[0];
      }
      currentBucket.entries.push({
        elo: parseInt(eloMatch[1], 10), change: 0,
        raw: `×${groupedCount}`,
        isGrouped: groupedCount > 1,
        hasManualDelta: true,
        groupedCount,
        kills: matchKills    ? parseInt(matchKills[1], 10)    : null,
        outlived: matchOutlived ? parseInt(matchOutlived[1], 10) : null,
        type: status
      });
    }
  });

  return dayBuckets;
}

/**
 * Parses a player stats HTML page into structured raw data.
 * Main entry point for player data parsing.
 *
 * @param {string} html - Raw HTML string from the fetcher.
 * @param {string} username - Original username used in the request (fallback).
 * @returns {{ canonicalUsername: string, headerRank: string|null, headerElo: number|null, dayBuckets: Array }} Structured raw data.
 */
function parsePlayerPage(html, username) {
  const $ = cheerio.load(html);

  const canonicalUsername = extractCanonicalUsername($, username);
  const { headerRank, headerElo } = extractHeaderInfo($);
  const dayBuckets = extractDayBuckets($, { headerRank, headerElo });

  return { canonicalUsername, headerRank, headerElo, dayBuckets };
}

/**
 * Parses the top-players leaderboard HTML page.
 * Main entry point for leaderboard parsing.
 *
 * @param {string} html - Raw HTML string from the fetcher.
 * @returns {Array<{ rank: number, name: string, elo: number }>} Sorted list of top 100 players.
 */
function parseLeaderboardPage(html) {
  const $ = cheerio.load(html);
  const players = [];

  const rows = $('tr.leaderboard-player-row');
  if (rows.length === 0) {
    logger.warn('[ScraperParser] WARNING: No rows found with selector tr.leaderboard-player-row');
    logger.debug(`[ScraperParser] HTML Snippet: ${html.substring(0, 500)}`);
  }

  rows.each((_, el) => {
    const $row     = $(el);
    const rankText = $row.find('.leaderboard-rank-cell').text().trim();
    const rankMatch = rankText.match(/#(\d+)/);
    const rank     = rankMatch ? parseInt(rankMatch[1], 10) : null;

    const link = $row.find('a[href^="/stats/"]');
    const name = link.text().trim();

    const eloText = $row.find('td:last-child').text().trim().replace(/,/g, '');
    const elo = parseInt(eloText, 10);

    if (name && rank && !isNaN(elo)) {
      if (!players.find(p => p.rank === rank)) {
        players.push({ rank, name, elo });
      }
    }
  });

  return players.sort((a, b) => a.rank - b.rank).slice(0, 100);
}

module.exports = {
  parsePlayerPage,
  parseLeaderboardPage
};
