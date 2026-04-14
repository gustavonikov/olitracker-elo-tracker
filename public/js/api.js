/**
 * Oli Tracker API Client
 * Optimized for high-throughput polling and cross-tab lock management.
 */

(function() {
  const TOP_PLAYERS_CACHE_KEY = 'top_players_cache';
  const TOP_PLAYERS_CACHE_TIME_KEY = 'top_players_cache_time';
  const TOP_PLAYERS_LOCK_KEY = 'top_players_fetch_lock';
  const CACHE_TTL = 30000; // 30 seconds

  // [V6.0] Cache and Lock Helpers
  const isCacheValid = () => {
    const time = localStorage.getItem(TOP_PLAYERS_CACHE_TIME_KEY);
    return time && (Date.now() - parseInt(time) < CACHE_TTL);
  };

  const hasLock = () => {
    const lockTime = localStorage.getItem(TOP_PLAYERS_LOCK_KEY);
    if (!lockTime) return false;
    // Auto-release lock after 5 seconds if fetching tab crashed
    if (Date.now() - parseInt(lockTime) > 5000) {
      localStorage.removeItem(TOP_PLAYERS_LOCK_KEY);
      return false;
    }
    return true;
  };

  const setLock = () => localStorage.setItem(TOP_PLAYERS_LOCK_KEY, Date.now().toString());
  const releaseLock = () => localStorage.removeItem(TOP_PLAYERS_LOCK_KEY);

  /**
   * Fetches top players with cross-tab locking.
   * Prevents multiple tabs from hammering the API at once.
   */
  window.getTopPlayers = async function(triggerSource = 'periodic') {
    if (isCacheValid()) {
      return JSON.parse(localStorage.getItem(TOP_PLAYERS_CACHE_KEY));
    }

    if (hasLock()) {
      // Passive wait: let the other tab finish the fetch
      let attempts = 0;
      while (hasLock() && attempts < 10) {
        await new Promise(r => setTimeout(r, 1000));
        if (isCacheValid()) return JSON.parse(localStorage.getItem(TOP_PLAYERS_CACHE_KEY));
        attempts++;
      }
    }

    setLock();
    try {
      // Add a small jitter (100-500ms) to stagger concurrent tab starts
      const jitter = Math.floor(Math.random() * 400) + 100;
      await new Promise(r => setTimeout(r, jitter));
      
      // Re-check cache after jitter in case someone else finished
      if (isCacheValid()) return JSON.parse(localStorage.getItem(TOP_PLAYERS_CACHE_KEY));

      const response = await fetch(`/api/top-players?source=web&trigger=${triggerSource}`);
      if (!response.ok) throw new Error('API_FETCH_FAILED');

      const data = await response.json();
      localStorage.setItem(TOP_PLAYERS_CACHE_KEY, JSON.stringify(data));
      localStorage.setItem(TOP_PLAYERS_CACHE_TIME_KEY, Date.now().toString());
      
      return data;
    } catch (error) {
      console.error('[API] Failed to fetch top players:', error);
      return [];
    } finally {
      releaseLock();
    }
  };

  /**
   * Universal fetch with identity verification.
   * Centralizes 401/403 handling for all player-based requests.
   *
   * @param {string} username - The player username or epicId to look up.
   * @param {string} [trigger='unknown'] - The trigger source for telemetry.
   * @returns {Promise<Object|null>} Player data, or null on 401 (redirect already fired).
   */
  window.fetchPlayerData = async function(username, trigger = 'unknown') {
    const url = `/api/search/${encodeURIComponent(username)}?trigger=${trigger}`;
    
    const res = await fetch(url);
    const data = await res.json().catch(() => ({}));

    // [V6.2] Session expired or unauthorized: redirect to login preserving reason.
    if (res.status === 401) {
      const reason = data.reason ? `&reason=${data.reason}` : '&reason=session_expired';
      const pathname = window.NavigationService ? window.NavigationService.getPathname() : window.location.pathname;
      const search = window.NavigationService ? window.NavigationService.getSearch() : window.location.search;
      const redirect = encodeURIComponent(pathname + search);
      
      if (window.NavigationService) {
        window.NavigationService.redirectToLogin(redirect, reason);
      } else {
        window.location.href = `/login?redirect=${redirect}${reason}`;
      }
      return null;
    }

    if (!res.ok) {
      throw new Error(data.error || 'FETCH_ERROR');
    }

    return data;
  };
})();
