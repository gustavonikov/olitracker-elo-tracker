/**
 * API interaction logic for fetching player data from the backend.
 */

/**
 * Fetches the top 100 players from the backend.
 * @returns {Promise<string[]>} A promise that resolves to an array of player names.
 */
export async function getTopPlayers() {
  try {
    const r = await fetch('/api/top-players');
    if (r.ok) return await r.json();
  } catch (e) {
    console.error('API Error: getTopPlayers failed', e);
  }
  return [];
}

// Global Bridge
window.getTopPlayers = getTopPlayers;
window.fetchPlayerData = fetchPlayerData;
window.fetchComparison = fetchComparison;

/**
 * Fetches ELO data for a specific username.
 * @param {string} username - The epic username to fetch.
 * @param {boolean} [force=false] - Whether to skip cache.
 * @returns {Promise<Object>} A promise that resolves to the player data object.
 */
export async function fetchPlayerData(username, force = false) {
  const url = `/api/elo/${encodeURIComponent(username)}?source=lookup${force ? '&skipCache=1' : ''}`;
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
export async function fetchComparison(usernames) {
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

// Global Bridge
window.getTopPlayers = getTopPlayers;
window.fetchPlayerData = fetchPlayerData;
window.fetchComparison = fetchComparison;
