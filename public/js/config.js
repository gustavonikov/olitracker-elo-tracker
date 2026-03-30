/**
 * Runtime configuration for Nikov Tracker.
 */
const CONFIG = {
  VERSION: '1.1.1',
  COMPARE: {
    MAX_PLAYERS: 5,
    MIN_PLAYERS: 2
  },
  CHART: {
    COLORS: ['#a855f7', '#10b981', '#3b82f6', '#ec4899', '#f59e0b'],
    LEGEND_PADDING: 30,
    MARKER_SIZE: 7,
    UPDATE_BADGE_TTL: 5000 // 5 seconds
  },
  STORAGE: {
    HISTORY_EXPIRY_DAYS: 7,
    MAX_HISTORY_ITEMS: 10
  }
};

// Global Exposure
window.CONFIG = CONFIG;
