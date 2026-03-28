const express = require('express');
const axios = require('axios');
const cheerio = require('cheerio');
const path = require('path');

const app = express();
const PORT = 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const FETCH_RETRIES = 3;

// Simple in-memory cache to prevent redundant scraping within short windows
const searchCache = new Map();
const CACHE_TTL = 5000; // 5 seconds

app.get('/api/elo/:username', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const { username } = req.params;

  if (!username || username.trim() === '') {
    return res.status(400).json({ error: 'Username is required' });
  }

  // --- Detailed Logging for Dashboard Visibility ---
  const source = req.query.source || 'unknown';
  const city = req.headers['x-vercel-ip-city'] ? decodeURIComponent(req.headers['x-vercel-ip-city']) : null;
  const country = req.headers['x-vercel-ip-country'];
  const location = city ? `${city}${country ? `, ${country}` : ''}` : 'Localhost/Unknown';
  console.log(`[🔍 ${source.toUpperCase()}] Player: ${username} | ${location}`);

  // Check cache first for performance (unless forced skip)
  const cacheKey = username.toLowerCase();
  const skipCache = req.query.skipCache === '1';

  if (!skipCache && searchCache.has(cacheKey)) {
    const cached = searchCache.get(cacheKey);
    if (Date.now() - cached.timestamp < CACHE_TTL) {
      return res.json(cached.data);
    }
  }

  const url = `https://olitracker.com/stats/${encodeURIComponent(username)}?timestamp=daily&group=ranked`;

  const sleep = ms => new Promise(r => setTimeout(r, ms));

  try {
    let response;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        response = await axios.get(url, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.5',
            'Referer': 'https://olitracker.com/',
          },
          timeout: 15000,
        });
        break; // success
      } catch (err) {
        // Silent retries unless final failure
        if (attempt === FETCH_RETRIES) {
          console.error(`[${username}] All attempts failed for ${username}.`);
          throw err;
        }
        await sleep(2000);
      }
    }

    const $ = cheerio.load(response.data);

    // --- Canonical Username Extraction ---
    // OLI <title> is usually "Username's Fortnite Ranked Match History"
    const pageTitle = $('title').text() || '';
    const canonicalUsername = pageTitle.includes("'s") 
      ? pageTitle.split("'s")[0].trim() 
      : (pageTitle.split('•')[0].trim() || username);
    
    // Check if what we got is actually a username (not just "Fortnite Match History")
    const finalUsername = (canonicalUsername && canonicalUsername.length > 1 && !canonicalUsername.includes('OLI Tracker'))
      ? canonicalUsername
      : username;

    // --- Day-aware scraping ---
    // Match rows:    win-outlinee / top-outlinee / loss-outlinee / grouped-outlinee
    // Day separators: bg-base-600 divs whose text contains "Session Recap" (e.g. "Session Recap March 27")
    // This is confirmed present in the server-rendered HTML.

    const MATCH_ROW_RE = /\b(win|top|loss|grouped)-outlinee\b/;
    const MONTH_RE = /(Today|Yesterday|January|February|March|April|May|June|July|August|September|October|November|December)\s*(\d{1,2})?/i;

    const dayBuckets = [{ label: 'Live Session', entries: [], rank: null, wins: null, winRate: null, totalMatches: null }];
    let currentBucket = dayBuckets[0];

    $('div.bg-base-600').each((_, el) => {
      const $el = $(el);
      if (!$el.text().trim()) return; // Early exit for empty nodes
      const classes = $el.attr('class') || '';
      const isMatchRow = MATCH_ROW_RE.test(classes);

      if (!isMatchRow) {
        const text = $el.text();
        if (!text.includes('Session Recap')) return;

        const cleanText = text.replace(/\s+/g, ' ');
        const dateMatch = cleanText.match(MONTH_RE);
        const dayLabel = dateMatch ? dateMatch[0].trim() : `Session ${dayBuckets.length}`;
        
        // Use more specific regex to avoid capturing the Date (Day 27) as Wins/Matches
        const wrMatch = cleanText.match(/Win Rate\s*[:|]?\s*([\d.]+%)/i) || cleanText.match(/\b([\d.]+%)\s+Win Rate\b/i);
        const winsMatch = cleanText.match(/\bWins\s*[:|]?\s*(\d+)\b/i) || cleanText.match(/\b(\d+)\s+Wins?\b/i);
        const matchesRecapMatch = cleanText.match(/\bMatches\s*[:|]?\s*(\d+)\b/i) || cleanText.match(/\b(\d+)\s+Matches?\b/i);

        // OLI headers summarize the matches that follow (BELOW).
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

      // --- Match row processing ---
      if (!currentBucket) return;

      let eloSpan = $el.find('span').filter((__, s) =>
        /^\d+\s+ELO\s+[+-]\d+$/.test($(s).text().trim())
      ).first();

      if (eloSpan.length) {
        const eloText = eloSpan.text().trim();
        const m = eloText.match(/^(\d+)\s+ELO\s+([+-]\d+)$/);
        if (m) {
          if (!currentBucket.rank) {
             const parent = eloSpan.parent();
             const firstSpan = parent.find('span').first();
             if (firstSpan.length && firstSpan.text().trim() !== eloText) {
               currentBucket.rank = firstSpan.text().trim();
             }
          }
          const rowText = $el.text().replace(/\s+/g, ' ').trim();
          const killsM = rowText.match(/\bKills\s+(\d+)\b/i);
          const outlivedM = rowText.match(/\bOutlived\s+(\d+)\b/i);

          currentBucket.entries.push({
            elo: parseInt(m[1], 10),
            change: parseInt(m[2], 10),
            raw: m[2],
            kills: killsM ? parseInt(killsM[1], 10) : null,
            outlived: outlivedM ? parseInt(outlivedM[1], 10) : null,
          });
        }
      } else {
        const fullText = $el.text().replace(/\s+/g, ' ').trim();
        const eloChangeMatch = fullText.match(/\b(\d{3,6})\s+ELO\s+([+-]\d+)\b/);
        if (eloChangeMatch) {
          const killsM2 = fullText.match(/\bKills\s+(\d+)\b/i);
          const outlivedM2 = fullText.match(/\bOutlived\s+(\d+)\b/i);
          if (!currentBucket.rank) {
            const rankMatch = fullText.match(/#\d+\s+\w+/);
            if (rankMatch) currentBucket.rank = rankMatch[0];
          }
          currentBucket.entries.push({
            elo: parseInt(eloChangeMatch[1], 10),
            change: parseInt(eloChangeMatch[2], 10),
            raw: eloChangeMatch[2],
            kills: killsM2 ? parseInt(killsM2[1], 10) : null,
            outlived: outlivedM2 ? parseInt(outlivedM2[1], 10) : null,
          });
          return;
        }

        const eloMatch = fullText.match(/\b(\d{3,6})\s+ELO\b/);
        if (eloMatch) {
          const countMatch = fullText.match(/^(\d+)\s+Matches?\b/i);
          const groupedCount = countMatch ? parseInt(countMatch[1], 10) : 1;
          const groupedKillsM = fullText.match(/\bKills\s+(\d+)\b/i);
          const groupedOutlivedM = fullText.match(/\bOutlived\s+(\d+)\b/i);
          if (!currentBucket.rank) {
            const rankMatch = fullText.match(/#\d+\s+\w+/);
            if (rankMatch) currentBucket.rank = rankMatch[0];
          }
          currentBucket.entries.push({
            elo: parseInt(eloMatch[1], 10),
            change: 0,
            raw: `×${groupedCount}`,
            isGrouped: true,
            groupedCount: groupedCount,
            kills: groupedKillsM ? parseInt(groupedKillsM[1], 10) : null,
            outlived: groupedOutlivedM ? parseInt(groupedOutlivedM[1], 10) : null,
          });
        }
      }
    });

    // Post-process: recalculate ELO changes across ALL buckets to fix the "+161" bug.
    // We trust the math [Current ELO - Previous ELO] whenever grouped matches are involved.
    const allMatches = dayBuckets.flatMap(b => b.entries);
    for (let i = 0; i < allMatches.length - 1; i++) {
      const current = allMatches[i];
      const previous = allMatches[i + 1];
      
      // If either match is grouped, OLI's reported change might be accumulated or zero.
      // Force recalculation to ensure consistency.
      if (current.isGrouped || previous.isGrouped) {
        const diff = current.elo - previous.elo;
        current.change = diff;
        if (!current.isGrouped) {
          current.raw = (diff >= 0 ? '+' : '') + diff;
        }
      }
    }

    const filledBuckets = dayBuckets.filter(b => b.entries.length > 0);

    console.log(`[${username}] ${filledBuckets.length} day(s):`);
    filledBuckets.forEach(b => {
      const net = b.entries.reduce((s, e) => s + e.change, 0);
      console.log(`  ${b.label}: ${b.entries.length} entries, net ${net > 0 ? '+' : ''}${net}`);
    });

    if (filledBuckets.length === 0) {
      return res.status(200).json({
        username,
        days: [],
        message: 'No recent ranked activity found for this player.',
      });
    }

    // Build response: one object per day
    const days = dayBuckets.map(b => {
      if (!b.entries || b.entries.length === 0) return null;


      let netNum = 0;
      let netIsEstimated = false;

      // Group matches are newest-to-oldest, so indices [i] are newer than [i+1]
      // To calculate change for entry [i], we subtract the ELO of entry [i+1]
      for (let i = 0; i < b.entries.length; i++) {
        const current = b.entries[i];
        const next = b.entries[i+1]; // The chronologically older match

        if (current.isGrouped) {
          if (next) {
            current.change = current.elo - next.elo;
          } else {

            // Last match of the session is grouped: we don't know the starting ELO
            current.change = 0;
            netIsEstimated = true;
          }
        } else {
          // Individual rows: usually have their own change value from OLI,
          // but we verify/recalculate across boundaries using the next match
          if (next) {
            current.change = current.elo - next.elo;
          }
        }
        netNum += current.change;
      }

      const netRaw = netNum >= 0 ? `+${netNum}` : `${netNum}`;
      const currentElo = b.entries[0].elo;

      const chips = b.entries.map(e => {
        if (e.isGrouped) {
          const known = e.change !== 0;
          const changeStr = known ? (e.change >= 0 ? `+${e.change}` : `${e.change}`) : '';
          const hasStats = e.kills !== null && e.kills !== undefined;
          const base = changeStr ? `${e.raw}:${changeStr}` : e.raw;
          return hasStats ? `${base}|${e.kills}|${e.outlived ?? 0}` : base;
        }
        if (e.kills !== null && e.kills !== undefined) {
          return `${e.raw}|${e.kills}|${e.outlived ?? 0}`;
        }
        return e.raw;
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
        currentElo,
        totalMatches: computedTotal,
        totalKills,
        avgKills,
      };
    }).filter(Boolean);

    // Prepare flat match-level progression for the chart
    const progression = [];
    let cumulativeMatches = 0;
    // We want the chart to go from oldest to newest, so we traverse buckets backwards
    for (let i = dayBuckets.length - 1; i >= 0; i--) {
      const b = dayBuckets[i];
      if (!b.entries || b.entries.length === 0) continue;

      // entries within a day are newest-to-oldest, so we traverse them backwards too
      for (let j = b.entries.length - 1; j >= 0; j--) {
        const e = b.entries[j];
        if (e.elo != null) {
          const count = e.isGrouped ? (e.groupedCount || 1) : 1;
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

    const resultData = { username: finalUsername, days, progression, url };
    const cacheEntry = { timestamp: Date.now(), data: resultData };
    // Cache under both the requested input name and the official canonical name
    searchCache.set(username.toLowerCase(), cacheEntry);
    searchCache.set(finalUsername.toLowerCase(), cacheEntry);
    
    return res.json(resultData);

  } catch (err) {
    if (err.response?.status === 404) {
      return res.status(404).json({ error: `Hmm, we couldn't find "${username}". Check if the username is correct.` });
    }
    console.error('Scrape error:', err.message);
    return res.status(500).json({ error: 'OLI Tracker is not responding. Please try again in a moment.' });
  }

});

// Local dev: start server normally
// Vercel: export app as a serverless function
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`\n🎮 OLI Tracker ELO server running at http://localhost:${PORT}\n`);
  });
}

module.exports = app;
