/**
 * Utility functions and localStorage management for the Nikov Tracker.
 */

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Escapes HTML to prevent XSS.
 * @param {string} str - The string to escape.
 * @returns {string} The escaped string.
 */
function escapeHtml(str) {
  if (!str && str !== 0) return '';
  return String(str).replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));
}

/**
 * Gets favorite players from localStorage.
 * @returns {string[]} An array of player names.
 */
function getFavorites() {
  return JSON.parse(localStorage.getItem('fav_players') || '[]');
}

/**
 * Gets search history from localStorage, pruning expired items.
 * @returns {string[]} An array of recently searched player names.
 */
function getHistory() {
  const raw = JSON.parse(localStorage.getItem('search_history') || '[]');
  const now = Date.now();
  
  // Filter out expired items (and handle old simple string format)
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
 * @param {string} name - The player name to save.
 */
function saveToHistory(name) {
  if (!name) return;
  let raw = JSON.parse(localStorage.getItem('search_history') || '[]');
  const now = Date.now();

  // Filter out copies of current name and keep others that haven't expired
  raw = raw.filter(item => {
    const itemName = typeof item === 'string' ? item : item.name;
    const itemExpiry = typeof item === 'string' ? now + SEVEN_DAYS_MS : item.expiry;
    return itemName.toLowerCase() !== name.toLowerCase() && itemExpiry > now;
  });

  // Insert fresh entry at the top
  raw.unshift({ name, expiry: now + SEVEN_DAYS_MS });

  // Limit to 10 for dropdown visibility
  raw = raw.slice(0, 10);
  localStorage.setItem('search_history', JSON.stringify(raw));
}

/**
 * Clears all search history.
 */
function clearHistory() {
  localStorage.removeItem('search_history');
}

/**
 * Removes a specific name from history.
 * @param {string} name - The player name to remove.
 */
function removeFromHistory(name) {
  let raw = JSON.parse(localStorage.getItem('search_history') || '[]');
  const filtered = raw.filter(item => {
    const itemName = typeof item === 'string' ? item : item.name;
    return itemName.toLowerCase() !== name.toLowerCase();
  });
  localStorage.setItem('search_history', JSON.stringify(filtered));
}

/**
 * Toggles a favorite player in storage.
 * @param {string} name - The player name to toggle.
 * @returns {boolean} New state (true if favorited).
 */
function toggleFavoriteStorage(name) {
  let favs = getFavorites();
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
 * Clean Code Helper: Creates a DOM element with classes and attributes.
 * Reduces boilerplate in the UI layer.
 */
function createEl(tag, classes = [], attrs = {}, text = '') {
  const el = document.createElement(tag);
  if (Array.isArray(classes)) {
    classes.forEach(c => c && el.classList.add(c));
  } else if (classes && typeof classes === 'string') {
    el.classList.add(classes);
  }
  for (const [key, val] of Object.entries(attrs)) {
    el.setAttribute(key, val);
  }
  if (text) el.textContent = text;
  return el;
}

// Global Exposure
window.escapeHtml = escapeHtml;
window.getFavorites = getFavorites;
window.getHistory = getHistory;
window.saveToHistory = saveToHistory;
window.clearHistory = clearHistory;
window.removeFromHistory = removeFromHistory;
window.toggleFavoriteStorage = toggleFavoriteStorage;
window.createEl = createEl;
window.SEVEN_DAYS_MS = SEVEN_DAYS_MS;
