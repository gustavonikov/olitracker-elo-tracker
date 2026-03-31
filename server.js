const express = require('express');
const path = require('path');
const { scrapePlayerElo } = require('./scraper');
const leaderboardService = require('./services/leaderboardService');

const app = express();
const PORT = 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// -- CACHE --
const searchCache = new Map();
const CACHE_TTL = 5000; // 5 seconds

// -- ROUTES --

app.get('/api/top-players', async (req, res) => {
  try {
    const players = await leaderboardService.getLeaderboardSuggestions();
    res.json(players);
  } catch (err) {
    console.error('API Error /top-players:', err.message);
    res.status(500).json([]);
  }
});

// Rank logic moved to leaderboardService.js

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
    const nextRank = await leaderboardService.getNextRankInfo(latestDay?.rank, latestDay?.currentElo || 0);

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

// Start server and initialize leaderboard cache in background
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`\n🎮 Oli Tracker ELO server running at http://localhost:${PORT}\n`);
    
    // Warm up the cache in the background (Non-blocking)
    leaderboardService.initialize().catch(err => {
      console.error('[LeaderboardService] Critical error on boot initialization:', err.message);
    });
  });
}

module.exports = app;
