let _topPlayersPromise = null;
const TOP_PLAYERS_CACHE_KEY = 'top_players_cache';
const TOP_PLAYERS_TIME_KEY = 'top_players_cache_time';
const LOCK_KEY = 'top_players_fetch_lock';
const CACHE_TTL_MS = 1800000; // 30 minutes
const LOCK_TTL = 15000; // 15s safety timeout

/**
 * Fetches the TOP 100 players for search suggestions.
 * Uses a multi-tab strategy: 
 * 1. Shares an in-memory promise for the current tab.
 * 2. Uses a localStorage LOCK to prevent multiple tabs from hitting the server at once.
 */
async function getTopPlayers() {
  // 1. Check in-memory promise (for this session/tab)
  if (_topPlayersPromise) return _topPlayersPromise;

  // Helper to verify cache validity
  const isCacheValid = () => {
    try {
      const cachedTime = localStorage.getItem(TOP_PLAYERS_TIME_KEY);
      const cachedData = localStorage.getItem(TOP_PLAYERS_CACHE_KEY);
      if (!cachedTime || !cachedData) return false;
      const ageMs = Date.now() - parseInt(cachedTime);
      return ageMs < CACHE_TTL_MS;
    } catch (e) { return false; }
  };

  // 2. Initial Cache Check (Fast path)
  if (isCacheValid()) {
    console.log('[API] ⚡ Using cached Top 100 list');
    return JSON.parse(localStorage.getItem(TOP_PLAYERS_CACHE_KEY));
  }

  // 3. Coordinate with other tabs (Locking mechanism)
  const hasLock = () => {
    const lock = localStorage.getItem(LOCK_KEY);
    if (!lock) return false;
    const isStale = (Date.now() - parseInt(lock)) > LOCK_TTL;
    if (isStale) {
      localStorage.removeItem(LOCK_KEY);
      return false;
    }
    return true;
  };

  let attempts = 0;
  while (hasLock() && attempts < 10) {
    console.log('[API] 🔒 Fetch is locked by another tab. Waiting...');
    await new Promise(r => setTimeout(r, 1000));
    if (isCacheValid()) return JSON.parse(localStorage.getItem(TOP_PLAYERS_CACHE_KEY));
    attempts++;
  }

  // 4. Singleton Fetch (Lock and Load)
  _topPlayersPromise = (async () => {
    try {
      // Set the lock so other tabs wait for US
      localStorage.setItem(LOCK_KEY, Date.now().toString());

      // Jitter delay (extra safety against thundering herd)
      const jitter = Math.floor(Math.random() * 400) + 100;
      await new Promise(r => setTimeout(r, jitter));
      
      // Secondary check just in case someone beat us to it in those few milliseconds
      if (isCacheValid()) return JSON.parse(localStorage.getItem(TOP_PLAYERS_CACHE_KEY));

      console.log(`[API] 🌐 Fetching fresh Top 100 list... (Wait: ${jitter}ms)`);
      const r = await fetch('/api/top-players?source=web');
      if (r.ok) {
        const data = await r.json();
        if (Array.isArray(data) && data.length > 0) {
          localStorage.setItem(TOP_PLAYERS_CACHE_KEY, JSON.stringify(data));
          localStorage.setItem(TOP_PLAYERS_TIME_KEY, Date.now().toString());
          return data;
        }
      }
    } catch (e) {
      console.error('[API] Error: getTopPlayers failed', e);
    } finally {
      // Release the lock
      localStorage.removeItem(LOCK_KEY);
      _topPlayersPromise = null;
    }
    return [];
  })();

  return _topPlayersPromise;
}

/**
 * Fetches ELO data for a specific username.
 * @param {string} username - The epic username to fetch.
 * @param {boolean} [force=false] - Whether to skip cache.
 * @param {string} [source='lookup'] - The origin (web, overlay, compare).
 * @returns {Promise<Object>} A promise that resolves to the player data object.
 */
async function fetchPlayerData(username, force = false, source = 'lookup') {
  const url = `/api/elo/${encodeURIComponent(username)}?source=${source}${force ? '&skipCache=1' : ''}`;
  const res = await fetch(url);
  const data = await res.json();
  
  if (!res.ok) {
    throw new Error(data.error || 'Server error occurred during fetch');
  }
  
  return data;
}

/**
 * Fetches comparison data for multiple players.
 * @param {string[]} usernames - Array of usernames to compare.
 * @returns {Promise<Object>} A promise that resolves to the comparison data object.
 */
async function fetchComparison(usernames) {
  if (!usernames || usernames.length < 2) {
    throw new Error('Comparison requires at least 2 players');
  }
  
  const url = `/api/compare?names=${encodeURIComponent(usernames.join(','))}`;
  const res = await fetch(url);
  const data = await res.json();
  
  if (!res.ok) {
    throw new Error(data.error || 'Failed to fetch comparison data');
  }
  
  return data;
}

// Global Exposure
window.getTopPlayers = getTopPlayers;
window.fetchPlayerData = fetchPlayerData;
window.fetchComparison = fetchComparison;
