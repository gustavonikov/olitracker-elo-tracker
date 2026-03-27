const express = require('express');
const axios = require('axios');
const cheerio = require('cheerio');
const path = require('path');

const app = express();
const PORT = 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/elo/:username', async (req, res) => {
  const { username } = req.params;

  if (!username || username.trim() === '') {
    return res.status(400).json({ error: 'Username is required' });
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
        console.log(`[${username}] Attempt ${attempt} failed: ${err.message}`);
        if (attempt < 3) await sleep(2000);
        else throw err;
      }
    }

    const $ = cheerio.load(response.data);

    // --- Day-aware scraping ---
    // Match rows:    win-outlinee / top-outlinee / loss-outlinee / grouped-outlinee
    // Day separators: bg-base-600 divs whose text contains "Session Recap" (e.g. "Session Recap March 27")
    // This is confirmed present in the server-rendered HTML.

    const MATCH_ROW_RE = /\b(win|top|loss|grouped)-outlinee\b/;
    const MONTH_RE = /(January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2}/i;

    const dayBuckets = [];   // [{ label, entries: [{elo, change, raw}], rank }]
    let currentBucket = null;

    $('div.bg-base-600').each((_, el) => {
      const $el = $(el);
      const classes = $el.attr('class') || '';
      const isMatchRow = MATCH_ROW_RE.test(classes);

      if (!isMatchRow) {
        // Only use as a day separator if it contains "Session Recap" text
        const text = $el.text();
        if (!text.includes('Session Recap')) return;

        // Clean text to easily regex out the stats
        const cleanText = text.replace(/\s+/g, ' ');

        // Extract the real calendar date, e.g. "March 27"
        const dateMatch = cleanText.match(MONTH_RE);
        const label = dateMatch ? dateMatch[0] : `Day ${dayBuckets.length + 1}`;

        // Extract win rate, e.g. "Win Rate 33.3%"
        const wrMatch = cleanText.match(/Win Rate\s*([\d.]+%)/i);
        const winRate = wrMatch ? wrMatch[1] : null;

        // Extract wins count, e.g. "Wins 12"
        const winsMatch = cleanText.match(/\bWins\s+(\d+)\b/i);
        const wins = winsMatch ? parseInt(winsMatch[1], 10) : null;

        // Extract total match count from Session Recap header, e.g. "Matches 51"
        const matchesRecapMatch = cleanText.match(/\bMatches\s+(\d+)/i);
        const totalMatches = matchesRecapMatch ? parseInt(matchesRecapMatch[1], 10) : null;

        currentBucket = { label, winRate, wins, totalMatches, entries: [], rank: null };
        dayBuckets.push(currentBucket);
        return;
      }

      // --- Match row: look for the ELO span ---
      if (!currentBucket) return; // no session started yet, skip

      // Try full pattern first: "23574 ELO +68"
      let eloSpan = $el.find('span').filter((__, s) =>
        /^\d+\s+ELO\s+[+-]\d+$/.test($(s).text().trim())
      ).first();

      if (eloSpan.length) {
        const eloText = eloSpan.text().trim();
        const m = eloText.match(/^(\d+)\s+ELO\s+([+-]\d+)$/);
        if (!m) return;

        // Grab rank label if not yet set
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

      } else {
        // Fallback: span not found — search the full row text.
        const fullText = $el.text().replace(/\s+/g, ' ').trim();

        // First try: ELO + change in full text (different span structure, e.g. "7519 ELO +279")
        const eloChangeMatch = fullText.match(/\b(\d{3,6})\s+ELO\s+([+-]\d+)\b/);
        if (eloChangeMatch) {
          const elo = parseInt(eloChangeMatch[1], 10);
          const change = parseInt(eloChangeMatch[2], 10);
          if (!currentBucket.rank) {
            const rankMatch = fullText.match(/#\d+\s+\w+/);
            if (rankMatch) currentBucket.rank = rankMatch[0];
          }
          const killsM2 = fullText.match(/\bKills\s+(\d+)\b/i);
          const outlivedM2 = fullText.match(/\bOutlived\s+(\d+)\b/i);
          currentBucket.entries.push({
            elo, change, raw: eloChangeMatch[2],
            kills: killsM2 ? parseInt(killsM2[1], 10) : null,
            outlived: outlivedM2 ? parseInt(outlivedM2[1], 10) : null,
          });
          return;
        }

        // Second try: ELO only (grouped row or single match with no ELO change shown)
        const eloMatch = fullText.match(/\b(\d{3,6})\s+ELO\b/);
        if (!eloMatch) return;

        const elo = parseInt(eloMatch[1], 10);

        // Extract the grouped match count from text (e.g. "3 Matches" → 3)
        const countMatch = fullText.match(/^(\d+)\s+Matches?\b/i);
        const groupedCount = countMatch ? parseInt(countMatch[1], 10) : 1;

        // Grab rank from text if not yet set (e.g. "#35 Unreal")
        if (!currentBucket.rank) {
          const rankMatch = fullText.match(/#\d+\s+\w+/);
          if (rankMatch) currentBucket.rank = rankMatch[0];
        }

        // Scrape kills/outlived totals from grouped row (OLI shows aggregated stats)
        const groupedKillsM = fullText.match(/\bKills\s+(\d+)\b/i);
        const groupedOutlivedM = fullText.match(/\bOutlived\s+(\d+)\b/i);

        // Record as a ×N chip — no individual ELO change
        currentBucket.entries.push({
          elo,
          change: 0,
          raw: `×${groupedCount}`,
          isGrouped: true,
          kills: groupedKillsM ? parseInt(groupedKillsM[1], 10) : null,
          outlived: groupedOutlivedM ? parseInt(groupedOutlivedM[1], 10) : null,
        });
      }

    });


    // Post-process: recalculate ELO changes using consecutive ELO differences, but only for:
    // 1. Grouped entries (×N) — their combined ELO = elo[i] - elo[i+1]
    // 2. The individual entry immediately MORE RECENT than a grouped entry (index i where i+1 is grouped)
    //    — OLI Tracker sometimes reports accumulated ELO on this match, so we correct it.
    // All other individual entries keep OLI's reported value.
    dayBuckets.forEach(b => {
      for (let i = 0; i < b.entries.length; i++) {
        if (i + 1 >= b.entries.length) continue; // last entry: keep OLI's value
        const isGrouped = b.entries[i].isGrouped;
        const nextIsGrouped = b.entries[i + 1].isGrouped;
        if (isGrouped || nextIsGrouped) {
          const recalc = b.entries[i].elo - b.entries[i + 1].elo;
          b.entries[i].change = recalc;
          if (!isGrouped) {
            // Update the chip label for the adjacent individual entry
            b.entries[i].raw = (recalc >= 0 ? '+' : '') + recalc;
          }
        }
      }
    });

    // Cross-bucket fix: for the oldest entry of each day (last in entries[]),
    // if its ELO change is unknown (grouped or ×1 with change=0),
    // use the next bucket's (older day) currentElo as the prior ELO reference.
    // change = elo[last entry of day N] - currentElo[day N-1 (older)]
    dayBuckets.forEach((b, idx) => {
      const lastEntry = b.entries[b.entries.length - 1];
      if (!lastEntry) return;
      const needsCalc = lastEntry.isGrouped || lastEntry.change === 0;
      if (!needsCalc) return;
      const olderBucket = dayBuckets[idx + 1];
      if (!olderBucket || !olderBucket.entries.length) return;
      const priorElo = olderBucket.entries[0].elo; // currentElo of older day
      const change = lastEntry.elo - priorElo;
      lastEntry.change = change;
      if (!lastEntry.isGrouped) {
        lastEntry.raw = (change >= 0 ? '+' : '') + change;
      }
    });

    const filledBuckets = dayBuckets.filter(b => b.entries.some(e => !e.isGrouped));

    console.log(`[${username}] ${filledBuckets.length} day(s):`);
    filledBuckets.forEach(b => {
      const net = b.entries.reduce((s, e) => s + e.change, 0);
      console.log(`  ${b.label}: ${b.entries.length} entries, net ${net > 0 ? '+' : ''}${net}`);
    });

    if (filledBuckets.length === 0) {
      return res.status(200).json({
        username,
        days: [],
        message: 'No ELO change data available',
      });
    }

    // Build response: one object per day
    const days = filledBuckets.map((b, i) => {
      const net = b.entries.reduce((s, e) => s + e.change, 0);
      // Net is estimated if the oldest entry is grouped (its prior ELO is unknown)
      const lastEntry = b.entries[b.entries.length - 1];
      // Estimated only if last entry is grouped AND still has change=0
      // (cross-bucket calculation already attempted above)
      const netIsEstimated = lastEntry?.isGrouped === true && lastEntry.change === 0;
      const netRaw = (net >= 0 ? '+' : '') + net;
      // OLI Tracker lists matches newest-first.
      // The ELO at the very end of the day is the first match we see for that day.
      const currentElo = b.entries[0].elo;

      // Only show chips for entries that have an actual change value
      // For grouped rows, encode the calculated ELO change: ×3:+120 (or just ×3 if unknown)
      const chips = b.entries.map(e => {
        if (!e.raw) return null;
        if (e.isGrouped) {
          const known = e.change !== 0;
          const changeStr = known ? (e.change >= 0 ? `+${e.change}` : `${e.change}`) : '';
          // Encode kills/outlived for grouped chips: "×3:+120|37|215" or "×3|37|215" (no ELO)
          const hasStats = e.kills !== null && e.kills !== undefined;
          const base = changeStr ? `${e.raw}:${changeStr}` : e.raw;
          return hasStats ? `${base}|${e.kills}|${e.outlived ?? 0}` : base;
        }
        // Encode kills/outlived in chip string: "+279|5|72"
        if (e.kills !== null && e.kills !== undefined) {
          return `${e.raw}|${e.kills}|${e.outlived ?? 0}`;
        }
        return e.raw;
      }).filter(Boolean);

      // Total match count: authoritative from Session Recap, fallback to expanding ×N chips
      const computedTotal = chips.reduce((count, chip) => {
        if (chip.startsWith('×')) {
          // Handle both "×3" and "×3:+120" formats
          const colonIdx = chip.indexOf(':');
          const nStr = colonIdx >= 0 ? chip.slice(1, colonIdx) : chip.slice(1);
          return count + parseInt(nStr, 10);
        }
        return count + 1;
      }, 0);
      const totalMatches = b.totalMatches ?? computedTotal;

      return {
        label: b.label,
        rank: b.rank,
        winRate: b.winRate,
        wins: b.wins ?? null,
        entries: chips,
        netChange: netRaw,
        netIsEstimated,
        currentElo,
        totalMatches,
      };
    });

    return res.json({
      username,
      days,
      url,
    });

  } catch (err) {
    if (err.response?.status === 404) {
      return res.status(404).json({ error: `Player "${username}" not found` });
    }
    console.error('Scrape error:', err.message);
    return res.status(500).json({ error: 'Failed to fetch data. Try again later.' });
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
