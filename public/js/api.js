let _topPlayersPromise = null;
const TOP_PLAYERS_CACHE_KEY = 'nikov_top_players';
const TOP_PLAYERS_TIME_KEY = 'nikov_top_players_time';
const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes

/**
 * Fetches the top 100 players with smart client-side caching.
 * Prevents redundant hits from multiple tabs or rapid refreshes.
 */
async function getTopPlayers() {
  // 1. Check in-memory promise (for this session/tab)
  if (_topPlayersPromise) return _topPlayersPromise;

  // 2. Check localStorage (Shared across tabs)
  try {
    const cachedTime = localStorage.getItem(TOP_PLAYERS_TIME_KEY);
    const cachedData = localStorage.getItem(TOP_PLAYERS_CACHE_KEY);
    const now = Date.now();

    if (cachedTime && cachedData && (now - parseInt(cachedTime)) < CACHE_TTL_MS) {
      const parsed = JSON.parse(cachedData);
      if (Array.isArray(parsed) && parsed.length > 0) {
        console.log(`[API] Using cached Top 100 list (${Math.round((now - cachedTime)/1000)}s old)`);
        return parsed;
      }
    }
  } catch (e) {
    console.warn('[API] LocalStorage cache corrupted or disabled.');
  }

  // 3. Singleton Fetch (Lock parallel requests in this session)
  _topPlayersPromise = (async () => {
    try {
      console.log('[API] 🌐 Fetching fresh Top 100 list from server...');
      const r = await fetch('/api/top-players?source=web');
      if (r.ok) {
        const data = await r.json();
        if (Array.isArray(data)) {
          localStorage.setItem(TOP_PLAYERS_CACHE_KEY, JSON.stringify(data));
          localStorage.setItem(TOP_PLAYERS_TIME_KEY, Date.now().toString());
          return data;
        }
      }
    } catch (e) {
      console.error('[API] Error: getTopPlayers failed', e);
    } finally {
      _topPlayersPromise = null; // Unlock for next attempt if needed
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
