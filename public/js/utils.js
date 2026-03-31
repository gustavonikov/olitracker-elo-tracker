/**
 * Utility functions for DOM and HTML handling.
 */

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
window.createEl = createEl;
