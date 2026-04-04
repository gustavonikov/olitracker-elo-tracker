const playerService = require('../services/playerService');
const adminService = require('../services/adminService');
const leaderboardService = require('../services/leaderboardService');
const CONFIG = require('../config/config');
const Utils = require('../utils/utils');
const statsService = require('../services/statsService');

// Local sticky cache for intervals (Memory only to save Redis tax)
// Format: { username: { platform: string, interval: number, expires: number } }
const stickyCache = {};

/**
 * Controller for Player-related ELO and ranking operations.
 */
class PlayerController {

  /**
   * Main API handler for fetching ELO data.
   * Handles caching, security signatures, and dynamic hibernation.
   */
  async getPlayerElo(req, res) {
    const username = req.params.username;
    const source = req.query.source || 'web';
    const platform = (req.query.platform || 'TWITCH').trim().toUpperCase();
    const providedKey = (req.query.key || '').trim();

    if (!username?.trim()) {
      return res.status(400).json({ error: 'Username is required' });
    }

    // --- External Logging & Context ---
    const location = Utils.formatLocation(req.headers);
    const displaySource = source === 'overlay' ? (platform || 'OVERLAY') : source.toUpperCase();
    console.log(`[🔍 ${displaySource}] Player: ${username} | ${location}`);

    try {
      // 1. Fetch current settings (Dynamic Valve)
      const overlayConfig = await adminService.getOverlayConfig();

      // 2. Global Security Guard (Overlay Signature)
      const allowedClean = (overlayConfig.allowedPlayers || []).map(p => p.trim().toLowerCase());
      const isAllowed = allowedClean.includes(username.toLowerCase());
      const validKey = Utils.generateOverlaySignature(username);

      if (source === 'overlay') {
        if (!isAllowed) {
          console.warn(`[Blocked] 🛡️ Unauthorized player for overlay: ${username}`);
          return res.status(403).json({ error: 'Player not authorized.', hibernation: true });
        }

        if (!providedKey || providedKey !== validKey) {
          console.warn(`[Security] 🚫 Invalid signature for ${username} overlay!`);
          return res.status(403).json({ error: 'Access Denied: Invalid Status Signature.' });
        }
      }

      // 3. FETCH OR SCRAPE DATA (Delegated to Service)
      const previousElo = req.query.previousElo ? parseInt(req.query.previousElo, 10) : null;
      const result = await playerService.getPlayerData(username, source, previousElo);

      // 4. DYNAMIC HIBERNATION & CONCURRENCY INTELLIGENCE
      let dynamicConfig = { ...overlayConfig };
      const isManualHibernation = overlayConfig.min === 0;

      if (source === 'overlay' && !isManualHibernation) {
        // --- Concurrency Throttling (Safety first) ---
        // Register activity with platform and get breakdown
        await statsService.recordOverlayActivity(username, platform);
        const activeCount = await statsService.getActiveConcurrencyCount(CONFIG.OVERLAY.CONCURRENCY_WINDOW);

        if (activeCount > 1) {
          // Use dynamic step from Redis settings (or fallback)
          const step = overlayConfig.concurrencyStep ?? CONFIG.OVERLAY.CONCURRENCY_STEP;
          const multiplier = 1 + (activeCount - 1) * step;
          
          console.log(`[Server] 🚦 CONCURRENCY [${activeCount}]. Throttling intervals by ${multiplier.toFixed(2)}x (Step: ${step}).`);
          dynamicConfig.min = Math.round(dynamicConfig.min * multiplier);
          dynamicConfig.max = Math.round(dynamicConfig.max * multiplier);
        }

        if (result.eloChanged) {
          // 🚀 Match Finish Cooldown: Elo changed! Give player 5 mins of space
          // If the multiplier already pushed us above 300s, keep the higher value for safety.
          const finalCooldown = Math.max(CONFIG.OVERLAY.POST_CHANGE_COOLDOWN, dynamicConfig.min);
          
          console.log(`[Server] 🏁 Match Finish Cooldown for ${username}: Stretching next interval to ${Math.round(finalCooldown/1000)}s.`);
          dynamicConfig.min = finalCooldown;
          dynamicConfig.max = finalCooldown;
          dynamicConfig.forceNextPoll = finalCooldown;
        } else if (result.idleTime > CONFIG.OVERLAY.STAGNATION_LIMIT) {
          // 💤 Stagnation: No action for >45 mins (Auto-Hibernation)
          console.log(`[Server] 💤 Player ${username} is stagnant for ${Math.round(result.idleTime/60000)} mins. Entering Hibernation.`);
          dynamicConfig.min = CONFIG.OVERLAY.HIBERNATION_INTERVAL;
          dynamicConfig.max = CONFIG.OVERLAY.HIBERNATION_INTERVAL;
          dynamicConfig.forceNextPoll = CONFIG.OVERLAY.HIBERNATION_INTERVAL; // Force the long sleep
        }
      }

      // 5. CLEANUP & RESPONSE HEADERS
      res.setHeader('X-Cache', result._cached ? 'HIT' : 'MISS');
      delete result._cached;
      delete result.idleTime;

      if (isAllowed) dynamicConfig.signature = validKey;

      // --- Intelligent Predictive Sync (Sticky Alignment) ---
      if (source === 'overlay' && platform) {
        const now = Date.now();
        const cacheKey = username.toLowerCase();
        const existing = stickyCache[cacheKey];
        const DESIRED_GAP_MS = 5000; // 5s perfect heartbeat distance
        
        // If a sticky interval exists for a DIFFERENT platform
        if (existing && existing.platform !== platform) {
          // Calculate when the OTHER platform is expected to poll next
          const nextExpectedOther = existing.timestamp + existing.interval;
          
          // We want THIS platform to poll 5s AFTER the other one
          const targetTime = nextExpectedOther + DESIRED_GAP_MS;
          let alignmentInterval = targetTime - now;

          // Safety: If TikTok starts long after Twitch, use a standard random but keep the cache
          if (alignmentInterval < 5000 || alignmentInterval > (dynamicConfig.max * 2)) {
            alignmentInterval = Math.floor(Math.random() * (dynamicConfig.max - dynamicConfig.min + 1)) + dynamicConfig.min;
          }

          console.log(`[🔍 SYNC] Aligning ${platform.toUpperCase()} with ${existing.platform.toUpperCase()}. Next poll in ${Math.round(alignmentInterval/1000)}s`);
          
          dynamicConfig.forceNextPoll = alignmentInterval;
          dynamicConfig.min = alignmentInterval;
          dynamicConfig.max = alignmentInterval;

          // Update cache with this platform's truth too, to keep the cycle going
          stickyCache[cacheKey] = { platform, interval: alignmentInterval, timestamp: now };
        } else {
          // New roll for initial/expired cycle
          // If a cooldown was already forced by the logic above (min === max), respect it!
          const isForced = (dynamicConfig.min === dynamicConfig.max);
          const newInterval = isForced 
            ? dynamicConfig.min 
            : Math.floor(Math.random() * (dynamicConfig.max - dynamicConfig.min + 1)) + dynamicConfig.min;

          stickyCache[cacheKey] = { platform, interval: newInterval, timestamp: now };
          
          dynamicConfig.forceNextPoll = newInterval;
          dynamicConfig.min = newInterval;
          dynamicConfig.max = newInterval;
        }
      }

      const responseData = { ...result, overlayConfig: dynamicConfig };
      return res.json(responseData);

    } catch (err) {
      // 1. Emergency Lockdown (Circuit Breaker) Handling
      if (err.isLockdown) {
        return res.status(503).json({ 
          error: 'Scraping Paused: Anti-Bot Protection Active.', 
          hibernation: true, 
          cooldown: err.retryAfter || 1800000,
          message: 'The system detected a high block rate. Pausing to safeguard the server IP.'
        });
      }

      // 2. Not Found - Specific Player Doesn't Exist
      if (err.status === 404 || err.response?.status === 404) {
        return res.status(404).json({ error: `Hmm, we couldn't find "${username}". Make sure the name is correct.` });
      }

      // 3. Generic Failures
      console.error(`[API] Scrape failed for ${username}:`, err.message);
      return res.status(500).json({ error: 'Internal server error or Oli Tracker unavailable.' });
    }
  }

  /**
   * Fetch top players leaderboard suggestions.
   * This is a light wrapper for the leaderboardService.
   */
  async getTopPlayers(req, res) {
    console.log('[API] /top-players hit');
    try {
      // Cache at the Edge (CDN) for 30 minutes
      res.setHeader('Cache-Control', 'public, s-maxage=1800, stale-while-revalidate=300');
      const players = await leaderboardService.getLeaderboardSuggestions();
      res.json(players);
    } catch (err) {
      console.error('[API] /top-players error:', err.message);
      res.status(500).json([]);
    }
  }
}

module.exports = new PlayerController();
