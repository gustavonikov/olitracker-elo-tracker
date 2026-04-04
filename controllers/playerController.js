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

    const location = Utils.formatLocation(req.headers);
    const trigger = req.query.trigger || 'unknown';
    const displaySource = source === 'overlay' ? (platform || 'OVERLAY') : source.toUpperCase();
    console.log(`[🔍 ${displaySource}] Player: ${username} | Trigger: ${trigger.toUpperCase()} | ${location}`);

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
        
        // 3. Adaptive Poll Interval (Congestion Control) - Based on UNIQUE PLAYERS
        const activePlayers = await statsService.getActiveUniquePlayersCount(CONFIG.OVERLAY.CONCURRENCY_WINDOW);
        let multiplier = 1.0;
        let throttleMsg = '';
        
        if (activePlayers > 1) {
          const step = dynamicConfig.scalingStep ?? CONFIG.OVERLAY.CONCURRENCY_STEP;
          multiplier = 1 + (activePlayers - 1) * step;
          throttleMsg = ` | 🚦 Throttling: ${multiplier.toFixed(2)}x (${activePlayers} Users)`;
        } else {
          throttleMsg = ` | ✅ 1.0x (No Throttle)`;
        }
        
        dynamicConfig.min = Math.round(dynamicConfig.min * multiplier);
        dynamicConfig.max = Math.round(dynamicConfig.max * multiplier);

        let statusMsg = '';
        if (result.eloChanged) {
          const finalCooldown = Math.max(CONFIG.OVERLAY.POST_CHANGE_COOLDOWN, dynamicConfig.min);
          statusMsg = ` | 🏁 MATCH FINISH! (5m Cooldown)`;
          dynamicConfig.forceNextPoll = finalCooldown;
          dynamicConfig.min = finalCooldown;
          dynamicConfig.max = finalCooldown;
        } else if (result.idleTime > CONFIG.OVERLAY.STAGNATION_LIMIT) {
          statusMsg = ` | 💤 Stagnation (${Math.round(result.idleTime / 60000)}m)`;
          dynamicConfig.forceNextPoll = CONFIG.OVERLAY.HIBERNATION_INTERVAL;
          dynamicConfig.min = CONFIG.OVERLAY.HIBERNATION_INTERVAL;
          dynamicConfig.max = CONFIG.OVERLAY.HIBERNATION_INTERVAL;
        }

        // --- Intelligent Predictive Sync (Sticky Alignment) ---
        let syncMsg = '';
        const now = Date.now();
        const cacheKey = username.toLowerCase();
        const existing = stickyCache[cacheKey];
        const DESIRED_GAP_MS = 8000;
        let nextPollMs = 0;

        const isSpecialStatus = (statusMsg !== '');

        // Only attempt re-alignment if we are NOT in a special cooldown (Match Finish / Stagnation)
        if (!isSpecialStatus && existing && existing.platform !== platform) {
          const nextExpectedOther = existing.timestamp + existing.interval;
          const currentGap = nextExpectedOther - now;
          const partnerInterval = existing.interval || dynamicConfig.max;
          
          // Logic: We are aligned if the next poll of our partner is either ~8s away (we are leading)
          // OR if it's ~[PartnerInterval - 8s] away (we are following).
          const isInLeadWindow = (currentGap >= 2000 && currentGap <= 15000);
          const isInFollowWindow = (currentGap >= (partnerInterval - 15000) && currentGap <= (partnerInterval - 2000));
          const isActuallyAligned = isInLeadWindow || isInFollowWindow;

          if (!isActuallyAligned) {
            // If not aligned, target 8s after the other platform's next expected poll
            nextPollMs = (nextExpectedOther + DESIRED_GAP_MS) - now;
            
            // Safety guard: if calculation is crazy (too short/long), fallback to random
            if (nextPollMs < 10000 || nextPollMs > (dynamicConfig.max * 1.5)) {
              nextPollMs = Math.floor(Math.random() * (dynamicConfig.max - dynamicConfig.min + 1)) + dynamicConfig.min;
            }
            syncMsg = ` | 🔄 Sync: Re-aligning with ${existing.platform.toUpperCase()}`;
          } else {
            // Already aligned! 
            // If we are the follower (gap is large), inherit the partner's interval to stay in sync (Shared Jitter)
            if (isInFollowWindow && existing.interval) {
              nextPollMs = existing.interval;
              syncMsg = ` | 🔗 Sync: Aligned (Shadowing ${existing.interval/1000}s)`;
            } else {
              // We are the leader (gap is small), pick a new random interval for this cycle
              nextPollMs = Math.floor(Math.random() * (dynamicConfig.max - dynamicConfig.min + 1)) + dynamicConfig.min;
              syncMsg = ` | 🔗 Sync: Aligned (Leading ${nextPollMs/1000}s)`;
            }
          }
        } else {
          nextPollMs = (dynamicConfig.min === dynamicConfig.max) ? dynamicConfig.min : Math.floor(Math.random() * (dynamicConfig.max - dynamicConfig.min + 1)) + dynamicConfig.min;
          syncMsg = isSpecialStatus ? ` | 🔗 Sync: Paused (Cooldown)` : (existing ? ` | 🔗 Sync: Stable` : ` | 📥 Sync: First Poll`);
        }

        dynamicConfig.forceNextPoll = nextPollMs;
        dynamicConfig.min = nextPollMs;
        dynamicConfig.max = nextPollMs;
        stickyCache[cacheKey] = { platform, interval: nextPollMs, timestamp: now };

        console.log(`[🔍 ${platform.toUpperCase()}] ${username}${statusMsg}${syncMsg}${throttleMsg} | Next: ${Math.round(nextPollMs/1000)}s`);
      }

      // 5. CLEANUP & RESPONSE HEADERS
      res.setHeader('X-Cache', result._cached ? 'HIT' : 'MISS');
      delete result._cached;
      delete result.idleTime;

      if (isAllowed) dynamicConfig.signature = validKey;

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
