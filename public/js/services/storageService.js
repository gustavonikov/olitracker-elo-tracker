/**
 * StorageService - Manages localStorage for Favorites and Search History.
 * Extracted from the original monolithic codebase to ensure Single Responsibility.
 */
class StorageService {
  static SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

  /**
   * Gets favorite players from localStorage.
   * 
   * @returns {string[]} Array of favorite usernames.
   */
  static getFavorites() {
    return JSON.parse(localStorage.getItem('fav_players') || '[]');
  }

  /**
   * Gets search history from localStorage, pruning expired items.
   * 
   * @returns {string[]} Array of usernames in history.
   */
  static getHistory() {
    const raw = JSON.parse(localStorage.getItem('search_history') || '[]');
    const now = Date.now();

    // Filter out expired items
    const filtered = raw.filter(item => {
      if (typeof item === 'string') return true;
      return item.expiry > now;
    });

    // Update storage if items were pruned
    if (filtered.length !== raw.length) {
      localStorage.setItem('search_history', JSON.stringify(filtered));
    }

    return filtered.map(item => (typeof item === 'string' ? item : item.name));
  }

  /**
   * Saves a name to search history with a 7-day expiry.
   * 
   * @param {string} name - Player username to save.
   * @returns {void}
   */
  static saveToHistory(name) {
    if (!name) return;
    let raw = JSON.parse(localStorage.getItem('search_history') || '[]');
    const now = Date.now();

    // Filter out copies and expired items
    raw = raw.filter(item => {
      const itemName = typeof item === 'string' ? item : item.name;
      const itemExpiry = typeof item === 'string' ? now + this.SEVEN_DAYS_MS : item.expiry;
      return itemName.toLowerCase() !== name.toLowerCase() && itemExpiry > now;
    });

    // Insert fresh entry at the top
    raw.unshift({ name, expiry: now + this.SEVEN_DAYS_MS });

    // Limit to 10 for dropdown visibility
    raw = raw.slice(0, 10);
    localStorage.setItem('search_history', JSON.stringify(raw));
  }

  /**
   * Clears all search history from localStorage.
   * 
   * @returns {void}
   */
  static clearHistory() {
    localStorage.removeItem('search_history');
  }

  /**
   * Removes a specific name from search history.
   * 
   * @param {string} name - Player username to remove.
   * @returns {void}
   */
  static removeFromHistory(name) {
    let raw = JSON.parse(localStorage.getItem('search_history') || '[]');
    const filtered = raw.filter(item => {
      const itemName = typeof item === 'string' ? item : item.name;
      return itemName.toLowerCase() !== name.toLowerCase();
    });
    localStorage.setItem('search_history', JSON.stringify(filtered));
  }

  /**
   * Toggles a favorite player in storage.
   * 
   * @param {string} name - Player username.
   * @returns {boolean} True if the player was added to favorites, false if removed.
   */
  static toggleFavorite(name) {
    let favs = this.getFavorites();
    const idx = favs.indexOf(name);
    let isFav = false;

    if (idx >= 0) {
      favs.splice(idx, 1);
      isFav = false;
    } else {
      favs.push(name);
      isFav = true;
    }

    localStorage.setItem('fav_players', JSON.stringify(favs));
    return isFav;
  }

  /**
   * Client-Side Cache Layer: Saves data with a TTL (Default 30s).
   * 
   * @param {string} username - Player username.
   * @param {Object} data - The data to cache.
   * @returns {void}
   */
  static saveCache(username, data) {
    if (!username || !data) return;
    const cacheKey = `cache_${username.toLowerCase()}`;
    const cacheData = {
      timestamp: Date.now(),
      data: data
    };
    localStorage.setItem(cacheKey, JSON.stringify(cacheData));
  }

  /**
   * Client-Side Cache Layer: Retrieves data if still fresh (Default < 30s).
   * 
   * @param {string} username - Player username.
   * @param {number} [ttlMs=30000] - Specific TTL in milliseconds.
   * @returns {Object|null} Cached data if fresh, otherwise null.
   */
  static getCache(username, ttlMs = 30000) {
    if (!username) return null;
    const cacheKey = `cache_${username.toLowerCase()}`;
    const cached = localStorage.getItem(cacheKey);
    if (!cached) return null;

    try {
      const { timestamp, data } = JSON.parse(cached);
      const age = Date.now() - timestamp;
      if (age < ttlMs) return data;

      // [FIX] Prune stale entry immediately to prevent storage pollution
      localStorage.removeItem(cacheKey);
    } catch {
      localStorage.removeItem(cacheKey);
    }
    return null;
  }

  /**
   * Client-Side Cache Layer: Proactively removes ALL expired cache entries from localStorage.
   * 
   * @param {number} [ttlMs=30000] - TTL threshold in milliseconds.
   * @returns {void}
   */
  static pruneStaleCache(ttlMs = 30000) {
    const now = Date.now();
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith('cache_')) {
        try {
          const cachedValue = localStorage.getItem(key);
          if (!cachedValue) continue;
          const { timestamp } = JSON.parse(cachedValue);
          if (now - timestamp >= ttlMs) {
            localStorage.removeItem(key);
            i--; // Adjust index after removal
          }
        } catch {
          localStorage.removeItem(key);
          i--;
        }
      }
    }
  }

  /**
   * Client-Side Cache Layer: Forces deletion of a specific user cache.
   * 
   * @param {string} username - Player username.
   * @returns {void}
   */
  static clearCache(username) {
    if (!username) return;
    localStorage.removeItem(`cache_${username.toLowerCase()}`);
  }
  /**
   * Session Management: Gets current logged in user object from storage.
   * 
   * @returns {Object|null} User session object or null.
   */
  static getCurrentUser() {
    const sessionStr = sessionStorage.getItem('user_session');
    if (!sessionStr) return null;
    try {
      return JSON.parse(sessionStr);
    } catch {
      sessionStorage.removeItem('user_session');
      return null;
    }
  }

  /**
   * Returns true if the current session belongs to an admin.
   *
   * @returns {boolean}
   */
  static isAdmin() {
    return this.getCurrentUser()?.role === 'admin';
  }

  /**
   * Returns true if the current session's playerName matches the given username
   * (case-insensitive). Does NOT include an admin bypass — callers that need
   * admin bypass should combine: `StorageService.isAdmin() || StorageService.isOwner(name)`.
   *
   * @param {string} username - The player name to compare against the session.
   * @returns {boolean}
   */
  static isOwner(username) {
    if (!username) return false;
    const user = this.getCurrentUser();
    if (!user?.playerName) return false;
    return user.playerName.toLowerCase() === username.toLowerCase();
  }
}

// RESTORATION BRIDGE: Ensures 100% parity with legacy function calls in index.html
window.getFavorites = () => StorageService.getFavorites();
window.getHistory = () => StorageService.getHistory();
window.saveToHistory = (name) => StorageService.saveToHistory(name);
window.clearHistory = () => StorageService.clearHistory();
window.removeFromHistory = (name) => StorageService.removeFromHistory(name);
window.toggleFavoriteStorage = (name) => StorageService.toggleFavorite(name);
window.getCache = (name, ttl) => StorageService.getCache(name, ttl);
window.saveCache = (name, data) => StorageService.saveCache(name, data);
window.clearCache = (name) => StorageService.clearCache(name);
window.pruneStaleCache = (ttl) => StorageService.pruneStaleCache(ttl);
window.getCurrentUser = () => StorageService.getCurrentUser();

window.StorageService = StorageService;

// Node.js / Jest compatibility bridge
if (typeof module !== 'undefined' && module.exports) {
  module.exports = StorageService;
}
