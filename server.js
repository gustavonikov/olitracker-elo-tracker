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
    topPlayersExpiry = now + (60 * 60 * 1000); // 1 hour
    res.json(topPlayersCache);
  } catch (err) {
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

    // Prepare result without rawBuckets
    const resultData = { 
      username: result.username, 
      days: result.days, 
      progression: result.progression, 
      url: result.url 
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
