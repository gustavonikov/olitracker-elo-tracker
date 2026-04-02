// const { gotScraping } = require('got-scraping'); // Removed CJS require for v4 compatibility
let gotScrapingInstance;

/**
 * Lazy-loads the got-scraping v4 module (ESM) into our CommonJS project.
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
 */
function __injectMockInstance(instance) {
  gotScrapingInstance = instance;
}

const cheerio = require('cheerio');
const CONFIG = require('./config/config');
const Utils = require('./utils/utils');
const statsService = require('./services/statsService');

/**
 * Picks a random browser from the pool for got-scraping's native fingerprinting.
 * This delegates UA + header + TLS generation to got-scraping internally,
 * ensuring a fully consistent fingerprint instead of mixing manual headers.
 */
function getRandomBrowserProfile() {
  const pool = CONFIG.SCRAPER.BROWSER_POOL || [];
  return pool[Math.floor(Math.random() * pool.length)] || { name: 'chrome', minVersion: 118 };
}

/**
 * Returns a jittered delay to prevent robotic patterns.
 * (e.g. 2000ms base becomes something like 1850ms - 2600ms)
 */
function getJitteredDelay() {
  const base = CONFIG.SCRAPER.RETRY_DELAY;
  const variance = Math.floor(Math.random() * 800) - 200;
  return Math.max(1000, base + variance);
}

/**
 * Scrapes the leaderboard for top players names.
 * @param {string} [source='cron'] - The origin of the request.
 * @returns {Promise<string[]>}
 */
async function scrapeTopPlayers(source = 'cron') {
  try {
    const gotScraping = await getGotScraping();
    const browser = getRandomBrowserProfile();
    const response = await gotScraping({
      url: CONFIG.URLS.LEADERBOARD,
      timeout: { request: CONFIG.SCRAPER.TIMEOUT },
      headerGeneratorOptions: {
        browsers: [browser],
        operatingSystems: ['windows'],
        locales: ['en-US', 'en']
      },
      headers: CONFIG.SCRAPER.BASE_HEADERS // Only site-specific (Referer, Cookie)
    });

    const html = response.body;
    
    // Telemetry: Record successful scrape (Wait for it in serverless)
    await statsService.recordScrape(source, 'leaderboard');

    const $ = cheerio.load(html);
    const players = [];

    const rows = $('tr.leaderboard-player-row');
    if (rows.length === 0) {
      console.warn('[Scraper] WARNING: No rows found with selector tr.leaderboard-player-row');
      console.debug('[Scraper] HTML Snippet:', html.substring(0, 500));
    }

    rows.each((i, el) => {
      const $row = $(el);

      const rankText = $row.find('.leaderboard-rank-cell').text().trim();
      const rankMatch = rankText.match(/#(\d+)/);
      const rank = rankMatch ? parseInt(rankMatch[1], 10) : null;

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
  const url = `${CONFIG.URLS.PLAYER_STATS}${encodeURIComponent(username)}${CONFIG.URLS.PLAYER_QUERY}`;

  const gotScraping = await getGotScraping();
  let response;
  for (let attempt = 1; attempt <= CONFIG.SCRAPER.RETRIES; attempt++) {
    try {
      const browser = getRandomBrowserProfile();
      response = await gotScraping({
        url: url,
        headerGeneratorOptions: {
          browsers: [browser],
          operatingSystems: ['windows'],
          locales: ['en-US', 'en']
        },
        headers: CONFIG.SCRAPER.BASE_HEADERS, // Only site-specific (Referer, Cookie)
        timeout: { request: CONFIG.SCRAPER.TIMEOUT },
        retry: { limit: 0 } // Handling retries manually with jittered delay
      });
      break;
    } catch (err) {
      if (attempt === CONFIG.SCRAPER.RETRIES) {
        console.error(`[Scraper] All ${CONFIG.SCRAPER.RETRIES} attempts failed for ${username}.`);
        throw err;
      }
      const delay = getJitteredDelay();
      console.log(`[Scraper] Attempt ${attempt} failed. Retrying in ${Math.round(delay)}ms...`);
      await Utils.sleep(delay);
    }
  }

  // Detect if redirected to home or login (e.g., block or not found)
  const finalUrl = response.url || url;
  const isRedirected = !finalUrl.toLowerCase().includes('/stats/');

  if (isRedirected) {
    console.warn(`[Scraper] 🛡️ Redirect detected for ${username}. Final URL: ${finalUrl}`);
    const err = new Error(`Account "${username}" not found or request blocked.`);
    err.status = 404;
    throw err;
  }

  // Telemetry: Record successful scrape (Wait for it in serverless)
  await statsService.recordScrape(source, 'player', username);

  const html = response.body;
  // --- CLOUDFLARE / BLOCK DETECTION ---
  const isCloudflare = html.includes('cf-browser-verification') || html.includes('Checking your browser') || html.includes('challenges.cloudflare.com');
  const isAccessDenied = html.includes('Access Denied') || html.includes('403 Forbidden');
  
  if (isCloudflare || isAccessDenied) {
    console.warn(`[Scraper] 🛡️ Anti-bot challenge detected for ${username}. Status: ${response.statusCode}`);
    const err = new Error('Anti-bot challenge detected. Retrying...');
    err.status = 403;
    throw err;
  }

  const $ = cheerio.load(html);

  // --- Canonical Username Extraction (Robust: Title + H2) ---
  const pageTitle = $('title').text() || '';
  const h2Name = $('h2.text-3xl.font-bold').first().text().trim();
  let canonicalUsername = h2Name || username;
  
  if (!h2Name) {
    if (pageTitle.includes("'s")) {
      canonicalUsername = pageTitle.split("'s")[0].trim();
    } else if (pageTitle.includes('•')) {
      canonicalUsername = pageTitle.split('•')[0].trim();
    }
  }

  // Brand Filter: Reject generic site brands
  const brandRegex = /oli\s?tracker/i;
  const isBrand = brandRegex.test(canonicalUsername) || canonicalUsername.length < 2;
  const finalUsername = !isBrand ? canonicalUsername : username;

  // --- Global Header Extraction (Freshness Priority) ---
  let headerRank = null;
  let headerElo = null;

  // Search for the rank position + name in the top section (avoiding match rows)
  $('div').each((_, el) => {
    const $el = $(el);
    // Skip match rows and their children
    if ($el.hasClass('bg-base-600') || $el.closest('.bg-base-600').length) return;

    const text = $el.text().trim();
    if (text.match(/#\d+\s+\w+/) && !headerRank) {
        headerRank = text.match(/#\d+\s+\w+/)[0];
    }
    const eloMatch = text.match(/\b(\d{3,6})\s+ELO\b/);
    if (eloMatch && !headerElo) {
        headerElo = parseInt(eloMatch[1], 10);
    }
    if (headerRank && headerElo) return false; // Found both, exit each
  });

  // --- Day-aware scraping ---
  const MATCH_ROW_RE = /\b(win|top|loss|grouped)-outlin(e|ee)\b/;
  const MONTH_RE = /(Today|Yesterday|January|February|March|April|May|June|July|August|September|October|November|December)\s*(\d{1,2})?/i;

  const dayBuckets = [{ label: 'Live Session', entries: [], rank: headerRank, wins: null, winRate: null, totalMatches: null, currentElo: headerElo }];
  let currentBucket = dayBuckets[0];

  $('div.bg-base-600').each((_, el) => {
    const $el = $(el);
    const text = $el.text().trim();
    if (!text || text.includes('Reload')) return;

    const classes = $el.attr('class') || '';
    
    // FACT: Match rows contain " ELO" text. Headers contain "Session Recap".
    const isMatchRow = MATCH_ROW_RE.test(classes) || text.includes(' ELO');

    const typeMatch = classes.match(MATCH_ROW_RE);
    const matchType = typeMatch ? typeMatch[1] : null;

    if (!isMatchRow) {
      const text = $el.text();
      if (!text.includes('Session Recap')) return;

      const cleanText = text.replace(/\s+/g, ' ');
      const dateMatch = cleanText.match(MONTH_RE);
      let dayLabel = dateMatch ? dateMatch[0].trim() : `Session ${dayBuckets.length}`;
      // Normalize: Remove leading zero (e.g., "April 01" -> "April 1")
      dayLabel = dayLabel.replace(/ 0(\d)/, ' $1');

      const wrMatch = cleanText.match(/Win Rate\s*[:|]?\s*([\d.]+%)/i) || cleanText.match(/\b([\d.]+%)\s+Win Rate\b/i);
      const winsMatch = cleanText.match(/\bWins\s*[:|]?\s*(\d+)\b/i) || cleanText.match(/\b(\d+)\s+Wins?\b/i);
      const matchesRecapMatch = cleanText.match(/\bMatches\s*[:|]?\s*(\d+)\b/i) || cleanText.match(/\b(\d+)\s+Matches?\b/i);

      if (currentBucket.entries.length > 0) {
        currentBucket = {
          label: dayLabel,
          entries: [],
          rank: null,
          wins: winsMatch ? parseInt(winsMatch[1], 10) : null,
          winRate: wrMatch ? wrMatch[1] : null,
          totalMatches: matchesRecapMatch ? parseInt(matchesRecapMatch[1], 10) : null
        };
        dayBuckets.push(currentBucket);
      } else {
        currentBucket.label = dayLabel;
        if (wrMatch) currentBucket.winRate = wrMatch[1];
        if (winsMatch) currentBucket.wins = parseInt(winsMatch[1], 10);
        if (matchesRecapMatch) currentBucket.totalMatches = parseInt(matchesRecapMatch[1], 10);
      }
      return;
    }

    // Match row processing
    let eloSpan = $el.find('span').filter((__, s) =>
      /^\d+\s+ELO\s+[+-]\d+$/.test($(s).text().trim())
    ).first();

    if (eloSpan.length) {
      const eloText = eloSpan.text().trim();
      const m = eloText.match(/^(\d+)\s+ELO\s+[+-]\d+$/);
      if (m) {
        if (!currentBucket.rank) {
          const parent = eloSpan.parent();
          const firstSpan = parent.find('span').first();
          if (firstSpan.length && firstSpan.text().trim() !== eloText) {
            currentBucket.rank = firstSpan.text().trim();
          }
        }
        const rowText = $el.text().replace(/\s+/g, ' ').trim();
        const matchKills = rowText.match(/\bKills\s+(\d+)\b/i);
        const matchOutlived = rowText.match(/\bOutlived\s+(\d+)\b/i);

        const rawStatus = $el.find('div').first().text().trim();
        let finalStatus = (rawStatus && !rawStatus.toLowerCase().includes('match')) ? rawStatus : matchType;
        if (finalStatus) {
          const modeM = $el.text().match(/\b(Solo|Duos|Trios|Squads)\b/i);
          const mode = modeM ? ` (${modeM[0]})` : '';
          if (finalStatus.toLowerCase().includes('victory')) finalStatus = `Victory${mode}`;
          else if (finalStatus.toLowerCase().includes('defeat')) finalStatus = `Defeat${mode}`;
          else if (finalStatus.toLowerCase().includes('top')) {
            const topM = finalStatus.match(/Top\s+\d+/i);
            finalStatus = (topM ? topM[0] : 'Top Placement') + mode;
          }
        }

        currentBucket.entries.push({
          elo: parseInt(m[1], 10),
          change: 0,
          raw: '0',
          kills: matchKills ? parseInt(matchKills[1], 10) : null,
          outlived: matchOutlived ? parseInt(matchOutlived[1], 10) : null,
          type: finalStatus
        });
      }
    } else {
      const fullText = $el.text().replace(/\s+/g, ' ').trim();
      const eloChangeMatch = fullText.match(/\b(\d{3,6})\s+ELO\s+([+-]\d+)\b/);
      if (eloChangeMatch) {
        const matchKills = fullText.match(/\bKills\s+(\d+)\b/i);
        const matchOutlived = fullText.match(/\bOutlived\s+(\d+)\b/i);
        const rawStatus = $el.find('div').first().text().trim();
        let finalStatus = (rawStatus && !rawStatus.toLowerCase().includes('match')) ? rawStatus : matchType;
        if (finalStatus) {
          const modeM = $el.text().match(/\b(Solo|Duos|Trios|Squads)\b/i);
          const mode = modeM ? ` (${modeM[0]})` : '';
          if (finalStatus.toLowerCase().includes('victory')) finalStatus = `Victory${mode}`;
          else if (finalStatus.toLowerCase().includes('defeat')) finalStatus = `Defeat${mode}`;
          else if (finalStatus.toLowerCase().includes('top')) {
            const topM = finalStatus.match(/Top\s+\d+/i);
            finalStatus = (topM ? topM[0] : 'Top Placement') + mode;
          }
        }

        if (!currentBucket.rank) {
          const rankMatch = fullText.match(/#\d+\s+\w+/);
          if (rankMatch) currentBucket.rank = rankMatch[0];
        }

        currentBucket.entries.push({
          elo: parseInt(eloChangeMatch[1], 10),
          change: parseInt(eloChangeMatch[2], 10),
          raw: eloChangeMatch[2],
          kills: matchKills ? parseInt(matchKills[1], 10) : null,
          outlived: matchOutlived ? parseInt(matchOutlived[1], 10) : null,
          type: finalStatus
        });
        return;
      }

      const eloMatch = fullText.match(/\b(\d{3,6})\s+ELO\b/);
      if (eloMatch) {
        const countMatch = fullText.match(/^(\d+)\s+Matches?\b/i);
        const groupedCount = countMatch ? parseInt(countMatch[1], 10) : 1;
        const matchKills = fullText.match(/\bKills\s+(\d+)\b/i);
        const matchOutlived = fullText.match(/\bOutlived\s+(\d+)\b/i);
        const rawStatus = $el.find('div').first().text().trim();
        let finalStatus = (rawStatus && !rawStatus.toLowerCase().includes('match')) ? rawStatus : matchType;
        if (finalStatus) {
          const modeM = $el.text().match(/\b(Solo|Duos|Trios|Squads)\b/i);
          const mode = modeM ? ` (${modeM[0]})` : '';
          if (finalStatus.toLowerCase().includes('victory')) finalStatus = `Victory${mode}`;
          else if (finalStatus.toLowerCase().includes('defeat')) finalStatus = `Defeat${mode}`;
          else if (finalStatus.toLowerCase().includes('top')) {
            const topM = finalStatus.match(/Top\s+\d+/i);
            finalStatus = (topM ? topM[0] : 'Top Placement') + mode;
          }
        }

        if (!currentBucket.rank) {
          const rankMatch = fullText.match(/#\d+\s+\w+/);
          if (rankMatch) currentBucket.rank = rankMatch[0];
        }

        currentBucket.entries.push({
          elo: parseInt(eloMatch[1], 10),
          change: 0,
          raw: `×${groupedCount}`,
          isGrouped: groupedCount > 1,
          hasManualDelta: true,
          groupedCount: groupedCount,
          kills: matchKills ? parseInt(matchKills[1], 10) : null,
          outlived: matchOutlived ? parseInt(matchOutlived[1], 10) : null,
          type: finalStatus
        });
      }
    }
  });

  const allMatches = dayBuckets.flatMap(b => b.entries);
  for (let i = 0; i < allMatches.length - 1; i++) {
    const current = allMatches[i];
    const previous = allMatches[i + 1];
    const diff = current.elo - previous.elo;
    current.change = diff;
    if (!current.hasManualDelta) {
      current.raw = (diff >= 0 ? '+' : '') + diff;
    }
  }

  const filledBuckets = dayBuckets.filter(b => b.entries.length > 0);
  if (filledBuckets.length === 0) {
    const fallbackDay = {
      label: 'Live Session',
      rank: headerRank,
      currentElo: headerElo,
      entries: [],
      totalMatches: 0,
      netChange: "0",
      winRate: "0%"
    };
    return { username: finalUsername, days: [fallbackDay], message: 'No recent matches found, but showing current status.', url };
  }

  const days = dayBuckets.map(b => {
    if (!b.entries || b.entries.length === 0) return null;

    let netNum = 0;
    let netIsEstimated = false;

    for (let i = 0; i < b.entries.length; i++) {
      const current = b.entries[i];
      const isAbsoluteOldest = (current === allMatches[allMatches.length - 1]);
      if (isAbsoluteOldest) {
        current.change = 0;
        if (current.isGrouped) netIsEstimated = true;
      }
      netNum += current.change;
    }

    const netRaw = netNum >= 0 ? `+${netNum}` : `${netNum}`;
    const oldestMatch = allMatches[allMatches.length - 1];

    const chips = b.entries.map(e => {
      const type = e.type || '';
      if (e.hasManualDelta) {
        const isAbsoluteOldest = (e === oldestMatch);
        const known = !isAbsoluteOldest;
        const changeStr = known ? (e.change >= 0 ? `+${e.change}` : `${e.change}`) : '';
        const base = known ? `${e.raw}:${changeStr}` : e.raw;
        return `${base}|${e.kills ?? ''}|${e.outlived ?? ''}|${type}`;
      }
      return `${e.raw}|${e.kills ?? ''}|${e.outlived ?? ''}|${type}`;
    }).filter(Boolean);

    const computedTotal = chips.reduce((count, chip) => {
      if (chip.startsWith('×')) {
        const colonIdx = chip.indexOf(':');
        const nStr = colonIdx >= 0 ? chip.slice(1, colonIdx) : chip.slice(1);
        return count + parseInt(nStr, 10);
      }
      return count + 1;
    }, 0);

    const totalKills = b.entries.reduce((s, e) => s + (e.kills || 0), 0);
    const avgKills = computedTotal > 0 ? (totalKills / computedTotal).toFixed(2) : '0.00';

    return {
      label: b.label,
      rank: b.rank,
      winRate: b.winRate,
      wins: b.wins ?? null,
      entries: chips,
      netChange: netRaw,
      netIsEstimated,
      currentElo: b.entries[0].elo,
      totalMatches: computedTotal,
      totalKills,
      avgKills,
    };
  }).filter(Boolean);

  const progression = [];
  let cumulativeMatches = 0;
  for (let i = dayBuckets.length - 1; i >= 0; i--) {
    const b = dayBuckets[i];
    if (!b.entries || b.entries.length === 0) continue;
    for (let j = b.entries.length - 1; j >= 0; j--) {
      const e = b.entries[j];
      if (e.elo != null) {
        const count = e.hasManualDelta ? (e.groupedCount || 1) : 1;
        cumulativeMatches += count;
        progression.push({
          elo: e.elo,
          label: `${b.label} • ${e.isGrouped ? 'Group' : 'Match'}`,
          kills: e.kills,
          matchCount: cumulativeMatches,
          delta: count
        });
      }
    }
  }

  return { username: finalUsername, days, progression, url, rawBuckets: filledBuckets };
}

module.exports = {
  scrapeTopPlayers,
  scrapePlayerElo,
  __injectMockInstance
};
