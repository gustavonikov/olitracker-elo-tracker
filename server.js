const express = require('express');
const path = require('path');
const { scrapeTopPlayers, scrapePlayerElo } = require('./scraper');

const app = express();
const PORT = 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// -- CACHE --
const searchCache = new Map();
const CACHE_TTL = 5000; // 5 seconds
let topPlayersCache = null;
let topPlayersExpiry = 0;

// -- ROUTES --

app.get('/api/top-players', async (req, res) => {
  const now = Date.now();
  if (topPlayersCache && now < topPlayersExpiry) {
    return res.json(topPlayersCache);
  }

  try {
    const players = await scrapeTopPlayers();
    topPlayersCache = players;
    topPlayersExpiry = now + (20 * 60 * 1000); // 20 minutes
    res.json(topPlayersCache);
  } catch (err) {
    console.error('API Error /top-players:', err.message);
    res.status(500).json([]);
  }
});

/**
 * Calculates ELO needed for next rank based on cache
 */
async function getNextRankInfo(currentRankStr, currentElo) {
  // Ensure top players cache is populated
  const now = Date.now();
  if (!topPlayersCache || now >= topPlayersExpiry) {
    try {
      topPlayersCache = await scrapeTopPlayers();
      topPlayersExpiry = now + (20 * 60 * 1000);
    } catch (err) {
      console.error('Failed to populate top players cache on-demand:', err.message);
      return null;
    }
  }

  if (!topPlayersCache || topPlayersCache.length === 0) return null;

  // Extrar number from "#12 Global"
  const rankMatch = currentRankStr ? currentRankStr.match(/#(\d+)/) : null;
  const currentRank = rankMatch ? parseInt(rankMatch[1], 10) : null;

  let targetRank = null;
  let targetElo = null;

  if (currentRank && currentRank > 1) {
    // If they are on the leaderboard, target next one up
    targetRank = currentRank - 1;
    const nextPlayer = topPlayersCache.find(p => p.rank === targetRank);
    if (nextPlayer) {
      targetElo = nextPlayer.elo;
    } else {
      // If we don't have the specific rank (e.g. they are #101), target #100
      if (currentRank > 100) {
        targetRank = 100;
        const rank100 = topPlayersCache.find(p => p.rank === 100);
        if (rank100) targetElo = rank100.elo;
      }
    }
  } else if (!currentRank) {
    // If not on leaderboard at all, target #100 as entry point
    targetRank = 100;
    const rank100 = topPlayersCache.find(p => p.rank === 100);
    if (rank100) targetElo = rank100.elo;
  }

  if (targetElo && targetElo > currentElo) {
    return {
      targetRank: `#${targetRank}`,
      eloNeeded: targetElo - currentElo,
      targetElo: targetElo
    };
  }

  return null;
}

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

  // Check cache first
  const cacheKey = username.toLowerCase();
  const skipCache = req.query.skipCache === '1';

  if (!skipCache && searchCache.has(cacheKey)) {
    const cached = searchCache.get(cacheKey);
    if (Date.now() - cached.timestamp < CACHE_TTL) {
      return res.json(cached.data);
    }
  }

  try {
    const result = await scrapePlayerElo(username);
    
    // Logging logic (extracted from original for parity)
    if (result.rawBuckets) {
      console.log(`[${result.username}] ${result.rawBuckets.length} day(s):`);
      result.rawBuckets.forEach(b => {
        const net = b.entries.reduce((s, e) => s + e.change, 0);
        console.log(`  ${b.label}: ${b.entries.length} entries, net ${net > 0 ? '+' : ''}${net}`);
      });
    }

    // Include next rank info
    const latestDay = result.days && result.days[0];
    const nextRank = await getNextRankInfo(latestDay?.rank, latestDay?.currentElo || 0);

    // Prepare result without rawBuckets
    const resultData = { 
      username: result.username, 
      days: result.days, 
      progression: result.progression, 
      url: result.url,
      nextRank: nextRank
    };

    const cacheEntry = { timestamp: Date.now(), data: resultData };
    searchCache.set(username.toLowerCase(), cacheEntry);
    searchCache.set(result.username.toLowerCase(), cacheEntry);
    
    return res.json(resultData);

  } catch (err) {
    if (err.response?.status === 404) {
      return res.status(404).json({ error: `Hmm, we couldn't find "${username}". Check if the username is correct.` });
    }
    console.error('Scrape error:', err.message);
    return res.status(500).json({ error: 'Oli Tracker is not responding. Please try again in a moment.' });
  }
});

// Start & Export
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`\n🎮 Oli Tracker ELO server running at http://localhost:${PORT}\n`);
  });
}

module.exports = app;
