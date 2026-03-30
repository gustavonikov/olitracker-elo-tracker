const express = require('express');
const axios = require('axios');
const cheerio = require('cheerio');
const path = require('path');

const app = express();
const PORT = 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const FETCH_RETRIES = 3;

const searchCache = new Map();
const CACHE_TTL = 5000; // 5 seconds

// Leaderboard cache (1 hour) to keep the app fast and Oli Tracker happy
let topPlayersCache = null;
let topPlayersExpiry = 0;

app.get('/api/top-players', async (req, res) => {
  const now = Date.now();
  if (topPlayersCache && now < topPlayersExpiry) {
    return res.json(topPlayersCache);
  }

  try {
    const { data: html } = await axios.get('https://olitracker.com/ranked/battle-royale', {
      timeout: 10000,
      headers: { 'User-Agent': 'Mozilla/5.0' }
    });
    const $ = cheerio.load(html);
    const players = [];
    
    // Scrape valid player names from the leaderboard table
    $('a[href^="/stats/"]').each((i, el) => {
      const name = $(el).text().trim();
      if (name && !players.includes(name)) {
        players.push(name);
      }
    });

    topPlayersCache = players.slice(0, 100);
    topPlayersExpiry = now + (60 * 60 * 1000); // 1 hour
    res.json(topPlayersCache);
  } catch (err) {
    console.error('[!] Leaderboard scrape failed:', err.message);
    res.status(500).json([]);
  }
});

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
    const finalUsername = (canonicalUsername && canonicalUsername.length > 1 && !canonicalUsername.toLowerCase().includes('oli tracker'))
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

      const typeMatch = classes.match(MATCH_ROW_RE);
      const matchType = typeMatch ? typeMatch[1] : null;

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
    // Link ALL matches across day boundaries to ensure accurate ELO flow
    for (let i = 0; i < allMatches.length - 1; i++) {
      const current = allMatches[i];
      const previous = allMatches[i + 1];
      
      const diff = current.elo - previous.elo;
      current.change = diff;
      
      // Update the "raw" display (+XX) for individual matches to stay in sync
      if (!current.hasManualDelta) {
        current.raw = (diff >= 0 ? '+' : '') + diff;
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

        // Only mark as estimated if it's the absolute oldest record in the whole history
        const isAbsoluteOldest = (current === allMatches[allMatches.length - 1]);

        if (isAbsoluteOldest) {
          current.change = 0;
          if (current.isGrouped) {
            netIsEstimated = true;
          }
        }
        
        netNum += current.change;
      }

      const netRaw = netNum >= 0 ? `+${netNum}` : `${netNum}`;
      const currentElo = b.entries[0].elo;

      const oldestMatch = allMatches[allMatches.length - 1];

      const chips = b.entries.map(e => {
        const type = e.type || '';
        if (e.hasManualDelta) {
          const isAbsoluteOldest = (e === oldestMatch);
          const known = !isAbsoluteOldest; 
          const changeStr = known ? (e.change >= 0 ? `+${e.change}` : `${e.change}`) : '';
          const hasStats = e.kills !== null && e.kills !== undefined;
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
        currentElo,
        totalMatches: computedTotal,
        totalKills,
        avgKills,
      };
    }).filter(Boolean);

    // Prepare flat match-level progression for the chart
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
    return res.status(500).json({ error: 'Oli Tracker is not responding. Please try again in a moment.' });
  }

});

// Local dev: start server normally
// Vercel: export app as a serverless function
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`\n🎮 Oli Tracker ELO server running at http://localhost:${PORT}\n`);
  });
}

module.exports = app;
