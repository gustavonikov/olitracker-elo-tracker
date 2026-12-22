/**
 * OBS Overlay Controller (V4.0 - Oli API Edition)
 * Fetches player data and auto-configures its own refresh rate based
 * on instructions from the central server. Includes 30s client-cache.
 * Auth: JWT via ?token= query param (requireAuth reads req.query.token).
 */

// --- DYNAMIC STATE ---
let CURRENT_MIN_POLL = null;
let CURRENT_MAX_POLL = null;
const eloMemory = {}; // 🧠 Stateless memory keyed by username: { 'player1': 1234 }

// --- SESSION START ELO ---
// Captures the real-time ELO (headerElo) before the first ranked match of the day.
// Stored in localStorage with a UTC date key — auto-expires on next UTC day.
// Used as bridgeElo on the server to compute the first match's delta without Redis.
const SESSION_ELO_KEY = 'overlay_session_start_elo'; // { date: 'YYYY-MM-DD', elo: number }

/**
 * Returns the mode-isolated localStorage key for session start ELO.
 * Default BR preserves legacy key 'overlay_session_start_elo'.
 *
 * @param {string} [mode='br'] - Ranked mode ('br' | 'reload').
 * @returns {string} Key name for localStorage.
 */
function getSessionEloKey(mode = 'br') {
  return mode === 'reload' ? 'overlay_session_start_elo_reload' : SESSION_ELO_KEY;
}

// --- SAFETY FAILSAFE (Used only if server never responds or fails) ---
const INTERNAL_SAFETY_FALLBACK = 60000; // 1 minute

// Mirrors CONFIG.SECURITY.LOCKDOWN_DURATION_MS on the server.
// Used as client-side fallback when the 503 response omits the cooldown field.
const LOCKDOWN_FALLBACK_DURATION_MS = 30 * 60 * 1000; // 30 minutes

// --- LAYOUT RESOLUTION ---
// Reads ?layout= from the URL once at parse time. Falls back to classic-h.
// Uses NavigationService if available (consistent with the rest of the codebase).
const ACTIVE_LAYOUT = (() => {
  const search = window.NavigationService
    ? window.NavigationService.getSearch()
    : window.location.search;
  const raw = new URLSearchParams(search).get('layout') || 'classic-h';
  const VALID_LAYOUTS = [
    'classic-h', 'classic-v', 'simplified-h', 'simplified-v',
    'yamamoto-h', 'yamamoto-v', 'gokudera-h', 'gokudera-v',
    'tsuna-h', 'tsuna-v', 'lambo-h', 'lambo-v',
    'ryohei-h', 'ryohei-v', 'mukuro-h', 'mukuro-v',
    'hibari-h', 'hibari-v',
    'winterfest-h', 'winterfest-v', 'frostbite-h', 'frostbite-v',
    'giftbox-h', 'giftbox-v', 'xmas-night-h', 'xmas-night-v',
    'silent-night-h', 'silent-night-v'
  ];
  return VALID_LAYOUTS.includes(raw) ? raw : 'classic-h';
})();

// --- MODE RESOLUTION ---
// Reads ?mode= from the URL once at parse time. Falls back to br.
const ACTIVE_MODE = (() => {
  const search = window.NavigationService
    ? window.NavigationService.getSearch()
    : window.location.search;
  return new URLSearchParams(search).get('mode') === 'reload' ? 'reload' : 'br';
})();

/**
 * Returns the active layout container element from the DOM.
 * All rendering and error state logic should use this instead of hardcoded IDs.
 *
 * @returns {HTMLElement|null}
 */
function getActiveLayoutContainer() {
  return document.getElementById(`overlay-${ACTIVE_LAYOUT}`);
}

/**
 * Renders an error state in a context-aware way:
 * - OBS Browser Source: silently hides the overlay (game footage shows through on stream).
 * - Browser / preview: replaces body with a styled error screen for debugging.
 *
 * @param {{ title: string, message: string, hint: string, color: string }} opts
 */
function renderErrorState({ title, message, hint, color }) {
  const isOBS = !!(window.obsstudio && typeof window.obsstudio.getStatus === 'function');

  if (isOBS) {
    // Silent fail in OBS: make the source transparent so live stream shows only the game.
    document.body.style.visibility = 'hidden';
    document.body.style.background = 'transparent';
    console.warn(`[OBS Overlay] 🔕 Silent error — ${title}: ${message}`);
    return;
  }

  // Browser/preview: render descriptive error for debugging.
  document.body.innerHTML = `
    <div style="
      color: white;
      font-family: 'Outfit', sans-serif;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      height: 100vh;
      text-align: center;
      padding: 20px;
    ">
      <h1 style="font-size: 2.5rem; margin: 0; color: ${color};">${title}</h1>
      <p style="font-size: 1.1rem; opacity: 0.8; margin-top: 10px;">${message}</p>
      <div style="font-size: 0.7rem; opacity: 0.4; margin-top: 20px; text-transform: uppercase; letter-spacing: 0.1em;">
        ${hint}
      </div>
    </div>
  `;
  document.body.style.display = 'block';
  document.body.style.background = 'rgba(0,0,0,0.8)';

  if (typeof window !== 'undefined' && window.parent && window.parent !== window) {
    try {
      window.parent.postMessage({ type: 'NIKOV_OVERLAY_LOADED' }, '*');
    } catch {
      // Cross-origin fallback
    }
  }
}

/**
 * Checks if the OBS stream is currently live.
 * Returns true in non-OBS environments (browser/preview) to avoid false pauses.
 * Returns true unconditionally for Streamlabs — their window.obsstudio.getStatus()
 * compatibility layer does not reliably report streaming=true, which would permanently
 * activate Smart Pause and block all data refreshes.
 *
 * @returns {Promise<boolean>} True if streaming is active (or environment is non-OBS/Streamlabs).
 * @async
 */
async function isStreamingActive() {
  if (!window.obsstudio || typeof window.obsstudio.getStatus !== 'function') {
    return true; // Not inside OBS — always active (browser/preview mode)
  }

  // Streamlabs injects window.obsstudio for OBS compatibility, but their getStatus()
  // implementation doesn't reliably report streaming=true even when live.
  // Bypassing the check here prevents Smart Pause from permanently throttling Streamlabs overlays.
  if (EnvironmentService.isStreamlabs()) {
    return true;
  }

  return new Promise(resolve => {
    try {
      window.obsstudio.getStatus(status => {
        // streaming=true means the user is live. recording-only = pause.
        resolve(status?.streaming === true);
      });
    } catch {
      resolve(true); // Fail-open: don't block the overlay on OBS API errors
    }
  });
}

/**
 * Calculates a randomized interval based on server rules (or failsafe).
 *
 * @returns {number} Delay in milliseconds.
 */
function getRandomInterval() {
  // 0 means maintenance mode: poll very slowly (every 10 minutes)
  if (CURRENT_MIN_POLL === 0) {
    console.warn('[OBS Overlay] 💤 Maintenance Mode: Hibernating for 10 minutes...');
    return 600000;
  }

  const min = CURRENT_MIN_POLL ?? INTERNAL_SAFETY_FALLBACK;
  const max = CURRENT_MAX_POLL ?? (min + 10000); // add 10s jitter if no max
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/**
 * Fetches player data from the API.
 * Handles diverse status codes (403, 503) and configures local polling.
 *
 * @param {string} [trigger='scheduled_refresh'] - Reason for the fetch.
 * @returns {Promise<number|null>} Forced next poll interval or null.
 * @async
 */
async function fetchOverlayData(trigger = 'scheduled_refresh') {
  const search = window.NavigationService ? window.NavigationService.getSearch() : window.location.search;
  const urlParams = new URLSearchParams(search);
  const epicId = urlParams.get('id');
  const token = urlParams.get('token'); // JWT token for authenticated overlay sessions
  const mode = urlParams.get('mode') === 'reload' ? 'reload' : 'br';

  if (!epicId) {
    console.error('[OBS Overlay] ERROR: No Epic ID provided in URL. Use ?id=<epicId> (32-char UUID from your Dashboard)');
    const errHtml = '<div style="color:white; font-family:var(--font-primary)">Please add ?id=&lt;epicId&gt; to the URL (get it from your Dashboard)</div>';
    const ind = getActiveLayoutContainer();
    if (ind) {
      ind.innerHTML = errHtml;
      ind.classList.remove('hidden');
    }
    return;
  }

  // --- CLIENT-SIDE CACHE LAYER ---
  // If we have a fresh copy (< 30s) from this tab or the dashboard, use it!
  const cacheKey = mode === 'reload' ? `${epicId}:reload` : epicId;
  const cachedData = StorageService.getCache(cacheKey);
  if (cachedData) {
    console.log(`[OBS Overlay] ⚡ Cache Hit: Using local copy for [${epicId}] (${mode})`);
    updateOverlay(cachedData);
    return cachedData.overlayConfig ? cachedData.overlayConfig.forceNextPoll : null;
  }

  try {
    const previousElo = eloMemory[epicId] || null;
    const platformParam = urlParams.get('platform');

    // Session Start ELO: read from localStorage (same UTC day only).
    // Sent to server as bridgeElo for first-match delta calculation.
    const todayUtc = new Date().toISOString().split('T')[0];
    const sessionKey = getSessionEloKey(mode);
    let sessionStartElo = null;
    try {
      const rawSession = localStorage.getItem(sessionKey);
      const sessionData = rawSession ? JSON.parse(rawSession) : null;
      if (sessionData?.date === todayUtc) {
        sessionStartElo = sessionData.elo;
      } else if (rawSession) {
        // Stale entry from a previous day — clean up proactively.
        localStorage.removeItem(sessionKey);
      }
    } catch {
      // localStorage unavailable (e.g. private mode edge case) — fail silently.
    }

    // Auth: JWT token passed via ?token= URL param (requireAuth reads req.query.token)
    const tokenParam = token ? `&token=${encodeURIComponent(token)}` : '';
    const simplifiedParam = ACTIVE_LAYOUT.startsWith('simplified') ? '&simplified=1' : '';
    const sessionEloParam = sessionStartElo ? `&sessionStartElo=${sessionStartElo}` : '';
    const modeParam = mode === 'reload' ? '&mode=reload' : '';
    const fetchUrl = `/api/overlay/${encodeURIComponent(epicId)}?trigger=${trigger}${tokenParam}${previousElo ? `&previousElo=${previousElo}` : ''}${platformParam ? `&platform=${platformParam}` : ''}${simplifiedParam}${sessionEloParam}${modeParam}`;
    const response = await fetch(fetchUrl);
    if (!response) return null;

    // 🔥 Ghost Mode: Access Revoked (Remote Kill-Switch)
    if (response.status === 403) {
      const errData = await response.json().catch(() => ({}));
      const isSessionExpired = errData.action === 'relogin';
      const isNotConfigured = errData.action === 'contact_admin';

      const title = isSessionExpired ? 'Session Expired'
        : isNotConfigured ? 'Overlay Not Configured'
          : '403 Forbidden';

      const color = isSessionExpired || isNotConfigured ? '#f59e0b' : '#ef4444';
      const message = isSessionExpired
        ? 'Your session has expired. Please log in to the dashboard and copy your new overlay link.'
        : isNotConfigured
          ? (errData.message || 'Your account does not have an overlay set up. Please contact the admin.')
          : (errData.message || 'You are not authorized to access this overlay.');
      const hint = isSessionExpired
        ? 'Dashboard → Overlay Tab → Copy Link → Update OBS'
        : isNotConfigured
          ? 'Contact Admin → Dashboard → Seed Epic ID'
          : 'Nikov Tracker Security System';

      renderErrorState({ title, color, message, hint });
      return null; // Signal to STOP the loop entirely
    }

    // 🔥 Emergency Lockdown (Circuit Breaker) Detection
    if (response.status === 503) {
      const lockData = await response.json().catch(() => ({}));

      if (lockData.hibernation) {
        console.warn(`[OBS Overlay] 🚨 EMERGENCY LOCKDOWN: ${lockData.error || 'System Throttled'}`);

        const cooldown = lockData.cooldown || LOCKDOWN_FALLBACK_DURATION_MS;
        CURRENT_MIN_POLL = 0; // Signal maintenance mode

        const ind = getActiveLayoutContainer();
        if (ind) {
          ind.innerHTML = `<div class="o-maintenance">🛡️ SYSTEM THROTTLED<br><span>Pausing to avoid blocks. Resume in ${Math.ceil(cooldown / 60000)}m.</span></div>`;
          ind.classList.remove('hidden');
        }

        // Analytics: Track lockdown incident (503)
        if (window.trackTrackerEvent) {
          window.trackTrackerEvent('overlay_lockdown', { title: 'Emergency Lockdown', username: epicId, status: 503, cooldown, trigger });
        }

        // Let the main loop handle the next check when lockdown ends
        return cooldown;
      }

      // If it's a generic 503 (e.g., upstream timeout), throw so it retries normally
      throw new Error(lockData.error || 'Failed to fetch player data (Service Unavailable)');
    }

    // [V6.2] JWT Secret Rotated — token is valid in structure but signed with old secret.
    // Always means session expired in overlay context: no ownership check is possible.
    if (response.status === 401) {
      renderErrorState({
        title: 'Session Expired',
        color: '#f59e0b',
        message: 'Your session has expired. Please log in to the dashboard and copy your new overlay link.',
        hint: 'Dashboard → Overlay Tab → Copy Link → Update OBS'
      });

      const pathname = window.NavigationService ? window.NavigationService.getPathname() : window.location.pathname;
      const search = window.NavigationService ? window.NavigationService.getSearch() : window.location.search;
      const redirect = encodeURIComponent(pathname + search);
      const reason = '&reason=session_expired';

      if (window.NavigationService) {
        window.NavigationService.redirectToLogin(redirect, reason);
      } else {
        window.location.href = `/login?redirect=${redirect}${reason}`;
      }
      return null; // Signal to STOP the loop entirely
    }

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.error || 'Failed to fetch player data');
    }

    const data = await response.json();

    // Cache locally for 30s to help other sessions/tabs (Redis Saving)
    StorageService.saveCache(cacheKey, data);

    if (data.overlayConfig) {
      const { min, max } = data.overlayConfig;
      if (min !== CURRENT_MIN_POLL || max !== CURRENT_MAX_POLL) {
        console.log(`[OBS Overlay] 🛰️ Server Config Update: [${min / 1000}s - ${max / 1000}s]`);
        CURRENT_MIN_POLL = min;
        CURRENT_MAX_POLL = max;
      }
    }

    // 🧠 Store current ELO for next time (Stateless History)
    // All layouts display snapshotElo (headerElo when available) — eloMemory must mirror
    // the displayed value so previousElo sent to the server enables correct match detection.
    const eloToMemorize = data.headerElo || data.days?.[0]?.currentElo;
    if (eloToMemorize) {
      eloMemory[epicId] = eloToMemorize;
      console.log(`[OBS Overlay] 🧠 Memory Updated for ${epicId}: ${eloMemory[epicId]} ELO`);
    }

    updateOverlay(data);

    // Return the specific new interval if the server forced one (e.g., via Sticky Random or Cooldown)
    return data.overlayConfig ? data.overlayConfig.forceNextPoll : null;
  } catch (error) {
    console.error('[OBS Overlay] Fetch error:', error);
    // Analytics: Track sync error
    if (window.trackTrackerEvent) {
      window.trackTrackerEvent('overlay_sync_error', { title: 'Sync Error', username: (urlParams.get('id') || 'unknown').toLowerCase(), message: error.message, trigger });
    }
  }
}

// --- UI PERSISTENCE CACHE ---
const UI_CACHE_KEY = 'overlay_last_valid_state';

/**
 * Resolves the main ELO text. Players outside the tracked top (~1000) have no ELO
 * (0 in headerElo and days[0].currentElo), so the division promotion progress is
 * shown instead (compact, e.g. "50%"). Without both, keeps the legacy "N ELO" text.
 *
 * @param {number} currentElo - Resolved ELO snapshot (0 when untracked).
 * @param {number|null} [promotionProgression] - ranked_stats.promotion_progression (0-100).
 * @returns {string} Text for the `.o-elo-main` element.
 */
function formatEloMain(currentElo, promotionProgression) {
  if (!currentElo && Number.isFinite(promotionProgression)) {
    return `${promotionProgression}%`;
  }
  return `${currentElo} ELO`;
}

/**
 * Updates the physical DOM of the overlay with new player data.
 * Implements persistent fallback for ELO and rank.
 *
 * @param {Object} data - Processed player data from the API.
 * @returns {void}
 */
/**
 * Renders the classic-h (horizontal) layout into the given container.
 *
 * @param {HTMLElement} container
 * @param {{ rankDisplay: string, rankClass: string, lastRankHtml: string, currentElo: number, gainHtml: string, isNumberOne: boolean }} payload
 */
function renderClassicH(container, { rankDisplay, rankClass, lastRankHtml, currentElo, promotionProgression, gainHtml, isNumberOne, isElite500 }) {
  container.innerHTML = `
    <div class="overlay-section left">
      <div class="o-rank-badge ${rankClass}">${rankDisplay}</div>
      ${lastRankHtml || ''}
    </div>
    <div class="o-divider"></div>
    <div class="overlay-section right">
      <div class="o-elo-main">${formatEloMain(currentElo, promotionProgression)}</div>
      ${gainHtml}
    </div>
  `;
  if (isNumberOne) container.classList.add('is-number-one');
  else container.classList.remove('is-number-one');
  if (isElite500) container.classList.add('is-elite-500');
  else container.classList.remove('is-elite-500');
  container.classList.remove('hidden');
}

/**
 * Renders the classic-v (vertical) layout into the given container.
 *
 * @param {HTMLElement} container
 * @param {{ rankDisplay: string, rankClass: string, lastRankHtml: string, currentElo: number, gainHtml: string, isNumberOne: boolean }} payload
 */
function renderClassicV(container, { rankDisplay, rankClass, lastRankHtml, currentElo, promotionProgression, gainHtml, isNumberOne, isElite500 }) {
  container.innerHTML = `
    <div class="overlay-section top">
      <div class="o-rank-badge ${rankClass}">${rankDisplay}</div>
      ${lastRankHtml || ''}
    </div>
    <div class="o-divider-h"></div>
    <div class="overlay-section bottom">
      <div class="o-elo-main">${formatEloMain(currentElo, promotionProgression)}</div>
      ${gainHtml}
    </div>
  `;
  if (isNumberOne) container.classList.add('is-number-one');
  else container.classList.remove('is-number-one');
  if (isElite500) container.classList.add('is-elite-500');
  else container.classList.remove('is-elite-500');
  container.classList.remove('hidden');
}

/**
 * Renders the yamamoto-h (horizontal) layout into the given container.
 *
 * @param {HTMLElement} container
 * @param {{ rankDisplay: string, rankClass: string, lastRankHtml: string, currentElo: number, gainHtml: string, isNumberOne: boolean, isElite500: boolean }} payload
 */
function renderYamamotoH(container, { rankDisplay, rankClass, lastRankHtml, currentElo, promotionProgression, gainHtml, isNumberOne, isElite500 }) {
  container.innerHTML = `
    <div class="overlay-section left">
      <div class="o-rank-badge ${rankClass}">${rankDisplay}</div>
      ${lastRankHtml || ''}
    </div>
    <div class="o-divider"></div>
    <div class="overlay-section right">
      <div class="o-elo-main">${formatEloMain(currentElo, promotionProgression)}</div>
      ${gainHtml}
    </div>
    <canvas class="rain-canvas" aria-hidden="true"></canvas>
  `;
  if (isNumberOne) container.classList.add('is-number-one');
  else container.classList.remove('is-number-one');
  if (isElite500) container.classList.add('is-elite-500');
  else container.classList.remove('is-elite-500');
  container.classList.remove('hidden');
  startRainCanvas(container);
}

/**
 * Renders the yamamoto-v (vertical) layout into the given container.
 *
 * @param {HTMLElement} container
 * @param {{ rankDisplay: string, rankClass: string, lastRankHtml: string, currentElo: number, gainHtml: string, isNumberOne: boolean, isElite500: boolean }} payload
 */
function renderYamamotoV(container, { rankDisplay, rankClass, lastRankHtml, currentElo, promotionProgression, gainHtml, isNumberOne, isElite500 }) {
  container.innerHTML = `
    <div class="overlay-section top">
      <div class="o-rank-badge ${rankClass}">${rankDisplay}</div>
      ${lastRankHtml || ''}
    </div>
    <div class="o-divider-h"></div>
    <div class="overlay-section bottom">
      <div class="o-elo-main">${formatEloMain(currentElo, promotionProgression)}</div>
      ${gainHtml}
    </div>
    <canvas class="rain-canvas" aria-hidden="true"></canvas>
  `;
  if (isNumberOne) container.classList.add('is-number-one');
  else container.classList.remove('is-number-one');
  if (isElite500) container.classList.add('is-elite-500');
  else container.classList.remove('is-elite-500');
  container.classList.remove('hidden');
  startRainCanvas(container);
}

/**
 * Renders the gokudera-h (horizontal) layout into the given container.
 *
 * @param {HTMLElement} container
 * @param {{ rankDisplay: string, rankClass: string, lastRankHtml: string, currentElo: number, gainHtml: string, isNumberOne: boolean, isElite500: boolean }} payload
 */
function renderGokuderaH(container, { rankDisplay, rankClass, lastRankHtml, currentElo, promotionProgression, gainHtml, isNumberOne, isElite500 }) {
  container.innerHTML = `
    <div class="overlay-section left">
      <div class="o-rank-badge ${rankClass}">${rankDisplay}</div>
      ${lastRankHtml || ''}
    </div>
    <div class="o-divider"></div>
    <div class="overlay-section right">
      <div class="o-elo-main">${formatEloMain(currentElo, promotionProgression)}</div>
      ${gainHtml}
    </div>
    <canvas class="storm-canvas" aria-hidden="true"></canvas>
  `;
  if (isNumberOne) container.classList.add('is-number-one');
  else container.classList.remove('is-number-one');
  if (isElite500) container.classList.add('is-elite-500');
  else container.classList.remove('is-elite-500');
  container.classList.remove('hidden');
  startStormCanvas(container);
}

/**
 * Renders the gokudera-v (vertical) layout into the given container.
 *
 * @param {HTMLElement} container
 * @param {{ rankDisplay: string, rankClass: string, lastRankHtml: string, currentElo: number, gainHtml: string, isNumberOne: boolean, isElite500: boolean }} payload
 */
function renderGokuderaV(container, { rankDisplay, rankClass, lastRankHtml, currentElo, promotionProgression, gainHtml, isNumberOne, isElite500 }) {
  container.innerHTML = `
    <div class="overlay-section top">
      <div class="o-rank-badge ${rankClass}">${rankDisplay}</div>
      ${lastRankHtml || ''}
    </div>
    <div class="o-divider-h"></div>
    <div class="overlay-section bottom">
      <div class="o-elo-main">${formatEloMain(currentElo, promotionProgression)}</div>
      ${gainHtml}
    </div>
    <canvas class="storm-canvas" aria-hidden="true"></canvas>
  `;
  if (isNumberOne) container.classList.add('is-number-one');
  else container.classList.remove('is-number-one');
  if (isElite500) container.classList.add('is-elite-500');
  else container.classList.remove('is-elite-500');
  container.classList.remove('hidden');
  startStormCanvas(container);
}

/**
 * Renders the tsuna-h (horizontal) layout into the given container.
 *
 * @param {HTMLElement} container
 * @param {{ rankDisplay: string, rankClass: string, lastRankHtml: string, currentElo: number, gainHtml: string, isNumberOne: boolean, isElite500: boolean }} payload
 */
function renderTsunaH(container, { rankDisplay, rankClass, lastRankHtml, currentElo, promotionProgression, gainHtml, isNumberOne, isElite500 }) {
  const isUnreal = rankClass.includes('rank-unreal');
  const badgeContent = isUnreal
    ? `<canvas class="o-rank-flame-canvas" style="position: absolute; left: -10px; top: -35px; width: calc(100% + 20px); height: calc(100% + 45px); pointer-events: none; z-index: 0; overflow: visible;"></canvas><span class="o-rank-text">${rankDisplay}</span>`
    : rankDisplay;

  container.innerHTML = `
    <div class="overlay-section left">
      <div class="o-rank-badge ${rankClass}">${badgeContent}</div>
      ${lastRankHtml || ''}
    </div>
    <div class="o-divider"></div>
    <div class="overlay-section right">
      <div class="o-elo-main">${formatEloMain(currentElo, promotionProgression)}</div>
      ${gainHtml}
    </div>
    <canvas class="aurora-canvas" aria-hidden="true"></canvas>
  `;
  if (isNumberOne) container.classList.add('is-number-one');
  else container.classList.remove('is-number-one');
  if (isElite500) container.classList.add('is-elite-500');
  else container.classList.remove('is-elite-500');
  container.classList.remove('hidden');
  startAuroraCanvas(container);
  if (isUnreal) startRankFlameCanvas(container);
}

/**
 * Renders the tsuna-v (vertical) layout into the given container.
 *
 * @param {HTMLElement} container
 * @param {{ rankDisplay: string, rankClass: string, lastRankHtml: string, currentElo: number, promotionProgression?: number|null, gainHtml: string, isNumberOne: boolean, isElite500: boolean }} payload
 */
function renderTsunaV(container, { rankDisplay, rankClass, lastRankHtml, currentElo, promotionProgression, gainHtml, isNumberOne, isElite500 }) {
  const isUnreal = rankClass.includes('rank-unreal');
  const badgeContent = isUnreal
    ? `<canvas class="o-rank-flame-canvas" style="position: absolute; left: -10px; top: -35px; width: calc(100% + 20px); height: calc(100% + 45px); pointer-events: none; z-index: 0; overflow: visible;"></canvas><span class="o-rank-text">${rankDisplay}</span>`
    : rankDisplay;

  container.innerHTML = `
    <div class="overlay-section top">
      <div class="o-rank-badge ${rankClass}">${badgeContent}</div>
      ${lastRankHtml || ''}
    </div>
    <div class="o-divider-h"></div>
    <div class="overlay-section bottom">
      <div class="o-elo-main">${formatEloMain(currentElo, promotionProgression)}</div>
      ${gainHtml}
    </div>
    <canvas class="aurora-canvas" aria-hidden="true"></canvas>
  `;
  if (isNumberOne) container.classList.add('is-number-one');
  else container.classList.remove('is-number-one');
  if (isElite500) container.classList.add('is-elite-500');
  else container.classList.remove('is-elite-500');
  container.classList.remove('hidden');
  startAuroraCanvas(container);
  if (isUnreal) startRankFlameCanvas(container);
}

/**
 * Renders the lambo-h (horizontal) layout into the given container.
 *
 * @param {HTMLElement} container
 * @param {{ rankDisplay: string, rankClass: string, lastRankHtml: string, currentElo: number, promotionProgression?: number|null, gainHtml: string, isNumberOne: boolean, isElite500: boolean }} payload
 */
function renderLamboH(container, { rankDisplay, rankClass, lastRankHtml, currentElo, promotionProgression, gainHtml, isNumberOne, isElite500 }) {
  const isUnreal = rankClass.includes('rank-unreal');
  const badgeContent = isUnreal
    ? `<canvas class="o-rank-electric-canvas" style="position: absolute; inset: -10px; width: calc(100% + 20px); height: calc(100% + 20px); pointer-events: none; z-index: 0; overflow: visible;"></canvas><span class="o-rank-text">${rankDisplay}</span>`
    : rankDisplay;

  container.innerHTML = `
    <div class="overlay-section left">
      <div class="o-rank-badge ${rankClass}">${badgeContent}</div>
      ${lastRankHtml || ''}
    </div>
    <div class="o-divider"></div>
    <div class="overlay-section right">
      <div class="o-elo-main">${formatEloMain(currentElo, promotionProgression)}</div>
      ${gainHtml}
    </div>
    <canvas class="lightning-canvas" aria-hidden="true"></canvas>
  `;
  if (isNumberOne) container.classList.add('is-number-one');
  else container.classList.remove('is-number-one');
  if (isElite500) container.classList.add('is-elite-500');
  else container.classList.remove('is-elite-500');
  container.classList.remove('hidden');
  startLightningCanvas(container);
  if (isUnreal) startRankElectricCanvas(container);
}

/**
 * Renders the lambo-v (vertical) layout into the given container.
 *
 * @param {HTMLElement} container
 * @param {{ rankDisplay: string, rankClass: string, lastRankHtml: string, currentElo: number, promotionProgression?: number|null, gainHtml: string, isNumberOne: boolean, isElite500: boolean }} payload
 */
function renderLamboV(container, { rankDisplay, rankClass, lastRankHtml, currentElo, promotionProgression, gainHtml, isNumberOne, isElite500 }) {
  const isUnreal = rankClass.includes('rank-unreal');
  const badgeContent = isUnreal
    ? `<canvas class="o-rank-electric-canvas" style="position: absolute; inset: -10px; width: calc(100% + 20px); height: calc(100% + 20px); pointer-events: none; z-index: 0; overflow: visible;"></canvas><span class="o-rank-text">${rankDisplay}</span>`
    : rankDisplay;

  container.innerHTML = `
    <div class="overlay-section top">
      <div class="o-rank-badge ${rankClass}">${badgeContent}</div>
      ${lastRankHtml || ''}
    </div>
    <div class="o-divider-h"></div>
    <div class="overlay-section bottom">
      <div class="o-elo-main">${formatEloMain(currentElo, promotionProgression)}</div>
      ${gainHtml}
    </div>
    <canvas class="lightning-canvas" aria-hidden="true"></canvas>
  `;
  if (isNumberOne) container.classList.add('is-number-one');
  else container.classList.remove('is-number-one');
  if (isElite500) container.classList.add('is-elite-500');
  else container.classList.remove('is-elite-500');
  container.classList.remove('hidden');
  startLightningCanvas(container);
  if (isUnreal) startRankElectricCanvas(container);
}

/**
 * Escapes plain text for safe insertion into HTML content and attributes.
 * Kept local because overlay.html does not load utils.js.
 *
 * @param {string} str
 * @returns {string}
 */
function escapeGuardianText(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Builds the 7 dissolving mist divider segments used by Mukuro themes.
 *
 * @returns {string}
 */
function buildMistDividerSegments() {
  let html = '';
  for (let i = 0; i < 7; i++) {
    const delay = (-Math.random() * 4).toFixed(2);
    const duration = (3.6 + Math.random() * 0.9).toFixed(2);
    html += `<span class="mist-seg" style="animation-delay:${delay}s;animation-duration:${duration}s;"></span>`;
  }
  return html;
}

/**
 * Shared DOM renderer for Vongola Guardian horizontal and vertical layouts
 * (Ryohei, Mukuro, Hibari). Places the #1 crown icon outside .o-rank-text
 * so pure escaped rank text feeds data-text and aria-hidden propagation echoes.
 *
 * @param {HTMLElement} container
 * @param {{ rankDisplay: string, rankRaw?: string, crownSvg?: string, rankClass: string, lastRankHtml: string, currentElo: number, promotionProgression?: number|null, gainHtml: string, isNumberOne: boolean, isElite500: boolean }} payload
 * @param {{ isVertical: boolean, canvasClass: string, dividerInnerHtml?: string, rankEchoes?: boolean, onMount?: Function }} opts
 */
function renderGuardianLayout(container, { rankDisplay, rankRaw, crownSvg, rankClass, lastRankHtml, currentElo, promotionProgression, gainHtml, isNumberOne, isElite500 }, opts) {
  const isUnreal = rankClass.includes('rank-unreal');
  const rawText = rankRaw || String(rankDisplay || '').replace(/<[^>]*>/g, '').trim();
  const escapedText = escapeGuardianText(rawText);
  const iconHtml = (isNumberOne && crownSvg)
    ? `<span class="o-rank-icon">${crownSvg}</span>`
    : '';
  const echoesHtml = (opts.rankEchoes && isUnreal)
    ? `<span class="o-rank-echo o-rank-echo-1" aria-hidden="true">${escapedText}</span><span class="o-rank-echo o-rank-echo-2" aria-hidden="true">${escapedText}</span>`
    : '';
  const badgeContent = `${iconHtml}<span class="o-rank-text" data-text="${escapedText}">${escapedText}${echoesHtml}</span>`;
  const dividerClass = opts.isVertical ? 'o-divider-h' : 'o-divider';
  const primarySection = opts.isVertical ? 'top' : 'left';
  const secondarySection = opts.isVertical ? 'bottom' : 'right';

  container.innerHTML = `
    <canvas class="${opts.canvasClass}" aria-hidden="true"></canvas>
    <div class="overlay-section ${primarySection}">
      <div class="o-rank-badge ${rankClass}">${badgeContent}</div>
      ${lastRankHtml || ''}
    </div>
    <div class="${dividerClass}">${opts.dividerInnerHtml || ''}</div>
    <div class="overlay-section ${secondarySection}">
      <div class="o-elo-main">${formatEloMain(currentElo, promotionProgression)}</div>
      ${gainHtml}
    </div>
  `;

  if (isNumberOne) container.classList.add('is-number-one');
  else container.classList.remove('is-number-one');
  if (isElite500) container.classList.add('is-elite-500');
  else container.classList.remove('is-elite-500');
  container.classList.remove('hidden');

  if (opts.onMount) opts.onMount(container);
}

/**
 * Renders the ryohei-h (horizontal) Sun Flame layout.
 *
 * @param {HTMLElement} container
 * @param {object} payload
 */
function renderRyoheiH(container, payload) {
  renderGuardianLayout(container, payload, {
    isVertical: false,
    canvasClass: 'ryohei-canvas',
    onMount: startRyoheiCanvas
  });
}

/**
 * Renders the ryohei-v (vertical) Sun Flame layout.
 *
 * @param {HTMLElement} container
 * @param {object} payload
 */
function renderRyoheiV(container, payload) {
  renderGuardianLayout(container, payload, {
    isVertical: true,
    canvasClass: 'ryohei-canvas',
    onMount: startRyoheiCanvas
  });
}

/**
 * Renders the mukuro-h (horizontal) Mist Flame layout.
 *
 * @param {HTMLElement} container
 * @param {object} payload
 */
function renderMukuroH(container, payload) {
  renderGuardianLayout(container, payload, {
    isVertical: false,
    canvasClass: 'mukuro-canvas',
    dividerInnerHtml: buildMistDividerSegments(),
    onMount: startMukuroCanvas
  });
}

/**
 * Renders the mukuro-v (vertical) Mist Flame layout.
 *
 * @param {HTMLElement} container
 * @param {object} payload
 */
function renderMukuroV(container, payload) {
  renderGuardianLayout(container, payload, {
    isVertical: true,
    canvasClass: 'mukuro-canvas',
    dividerInnerHtml: buildMistDividerSegments(),
    onMount: startMukuroCanvas
  });
}

/**
 * Renders the hibari-h (horizontal) Cloud Flame layout.
 *
 * @param {HTMLElement} container
 * @param {object} payload
 */
function renderHibariH(container, payload) {
  renderGuardianLayout(container, payload, {
    isVertical: false,
    canvasClass: 'hibari-canvas',
    rankEchoes: true,
    onMount: startHibariCanvas
  });
}

/**
 * Renders the hibari-v (vertical) Cloud Flame layout.
 *
 * @param {HTMLElement} container
 * @param {object} payload
 */
function renderHibariV(container, payload) {
  renderGuardianLayout(container, payload, {
    isVertical: true,
    canvasClass: 'hibari-canvas',
    rankEchoes: true,
    onMount: startHibariCanvas
  });
}

/**
 * Checks whether a layout slug belongs to the seasonal Christmas suite.
 *
 * @param {string} layout
 * @returns {boolean}
 */
function isSeasonalTheme(layout) {
  return layout.startsWith('winterfest') ||
    layout.startsWith('frostbite') ||
    layout.startsWith('giftbox') ||
    layout.startsWith('xmas-night') ||
    layout.startsWith('silent-night');
}

/**
 * Builds the classic double-loop metallic gold SVG bow for Gift Box dividers.
 * Uses a suffix so horizontal and vertical containers never collide on gradient IDs.
 *
 * @param {string} idSuffix
 * @returns {string}
 */
function buildGiftBowSvg(idSuffix) {
  const satinId = `satinGold${idSuffix}`;
  const trimId = `goldTrimB${idSuffix}`;
  return `<svg class="gift-bow" viewBox="0 0 100 108" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <defs>
      <linearGradient id="${satinId}" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#fff4c4"/>
        <stop offset="48%" stop-color="#f5c758"/>
        <stop offset="100%" stop-color="#a16207"/>
      </linearGradient>
      <linearGradient id="${trimId}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#fef08a"/>
        <stop offset="100%" stop-color="#854d0e"/>
      </linearGradient>
    </defs>
    <g stroke="url(#${trimId})" stroke-width="2.6" stroke-linejoin="round" fill="url(#${satinId})">
      <path d="M47 44 L34 101 L40 96 L44 104 L54 46 Z"/>
      <path d="M53 44 L66 101 L60 96 L56 104 L46 46 Z"/>
      <path d="M50 42 C40 46 22 52 14 60 C20 64 36 58 50 44 Z"/>
      <path d="M50 42 C60 46 78 52 86 60 C80 64 64 58 50 44 Z"/>
      <path d="M50 40 C40 30 22 14 10 18 C4 20 6 32 12 38 C22 46 38 44 50 40 Z"/>
      <path d="M50 40 C60 30 78 14 90 18 C96 20 94 32 88 38 C78 46 62 44 50 40 Z"/>
    </g>
    <g fill="none" stroke="#6b4a14" stroke-opacity="0.4" stroke-width="1.6" stroke-linecap="round">
      <path d="M48 39 C38 32 24 23 14 25"/>
      <path d="M52 39 C62 32 76 23 86 25"/>
    </g>
    <rect x="42.5" y="32" width="15" height="16" rx="4" fill="url(#${satinId})" stroke="url(#${trimId})" stroke-width="2.6"/>
    <path d="M45 36 C48 38 52 38 55 36" fill="none" stroke="#6b4a14" stroke-opacity="0.4" stroke-width="1.2"/>
  </svg>`;
}

/**
 * Shared DOM renderer for seasonal horizontal and vertical overlay themes.
 *
 * @param {HTMLElement} container
 * @param {object} payload
 * @param {object} opts
 */
function renderSeasonalLayout(container, { rankDisplay, rankClass, lastRankHtml, currentElo, promotionProgression, gainHtml, isNumberOne, isElite500 }, opts) {
  const isUnreal = rankClass.includes('rank-unreal');
  const rankSnowHtml = (opts.rankSnow && isUnreal)
    ? '<canvas class="o-rank-snow-canvas" aria-hidden="true"></canvas>'
    : '';
  const badgeContent = `<span class="o-rank-text">${rankDisplay}</span>${rankSnowHtml}`;
  const dividerClass = opts.isVertical ? 'o-divider-h' : 'o-divider';
  const primarySection = opts.isVertical ? 'top' : 'left';
  const secondarySection = opts.isVertical ? 'bottom' : 'right';

  container.innerHTML = `
    <canvas class="${opts.canvasClass}" aria-hidden="true"></canvas>
    <div class="overlay-section ${primarySection}">
      <div class="o-rank-badge ${rankClass}">${badgeContent}</div>
      ${lastRankHtml || ''}
    </div>
    <div class="${dividerClass}">${opts.dividerInnerHtml || ''}</div>
    <div class="overlay-section ${secondarySection}">
      <div class="o-elo-main">${formatEloMain(currentElo, promotionProgression)}</div>
      ${gainHtml}
    </div>
  `;

  if (isNumberOne) container.classList.add('is-number-one');
  else container.classList.remove('is-number-one');
  if (isElite500) container.classList.add('is-elite-500');
  else container.classList.remove('is-elite-500');
  container.classList.remove('hidden');
}

const FAIRY_BULBS_HTML = '<span class="o-fairy-bulb red"></span><span class="o-fairy-bulb gold"></span><span class="o-fairy-bulb red"></span><span class="o-fairy-bulb gold"></span>';

/**
 * Renders the winterfest-h (horizontal) seasonal layout.
 *
 * @param {HTMLElement} container
 * @param {object} payload
 */
function renderWinterfestH(container, payload) {
  renderSeasonalLayout(container, payload, {
    isVertical: false,
    canvasClass: 'o-winterfest-canvas',
    dividerInnerHtml: FAIRY_BULBS_HTML
  });
  startWinterfestCanvas(container);
}

/**
 * Renders the winterfest-v (vertical) seasonal layout.
 *
 * @param {HTMLElement} container
 * @param {object} payload
 */
function renderWinterfestV(container, payload) {
  renderSeasonalLayout(container, payload, {
    isVertical: true,
    canvasClass: 'o-winterfest-canvas',
    dividerInnerHtml: FAIRY_BULBS_HTML
  });
  startWinterfestCanvas(container);
}

/**
 * Renders the frostbite-h (horizontal) seasonal layout.
 *
 * @param {HTMLElement} container
 * @param {object} payload
 */
function renderFrostbiteH(container, payload) {
  renderSeasonalLayout(container, payload, {
    isVertical: false,
    canvasClass: 'o-frostbite-canvas'
  });
  startFrostbiteCanvas(container);
}

/**
 * Renders the frostbite-v (vertical) seasonal layout.
 *
 * @param {HTMLElement} container
 * @param {object} payload
 */
function renderFrostbiteV(container, payload) {
  renderSeasonalLayout(container, payload, {
    isVertical: true,
    canvasClass: 'o-frostbite-canvas'
  });
  startFrostbiteCanvas(container);
}

/**
 * Renders the giftbox-h (horizontal) seasonal layout.
 *
 * @param {HTMLElement} container
 * @param {object} payload
 */
function renderGiftboxH(container, payload) {
  renderSeasonalLayout(container, payload, {
    isVertical: false,
    canvasClass: 'o-giftbox-canvas',
    dividerInnerHtml: buildGiftBowSvg('H')
  });
  startGiftboxCanvas(container);
}

/**
 * Renders the giftbox-v (vertical) seasonal layout.
 *
 * @param {HTMLElement} container
 * @param {object} payload
 */
function renderGiftboxV(container, payload) {
  renderSeasonalLayout(container, payload, {
    isVertical: true,
    canvasClass: 'o-giftbox-canvas',
    dividerInnerHtml: buildGiftBowSvg('V')
  });
  startGiftboxCanvas(container);
}

/**
 * Renders the xmas-night-h (horizontal) seasonal layout.
 *
 * @param {HTMLElement} container
 * @param {object} payload
 */
function renderXmasNightH(container, payload) {
  renderSeasonalLayout(container, payload, {
    isVertical: false,
    canvasClass: 'o-xmas-night-canvas',
    rankSnow: true
  });
  startXmasNightCanvas(container);
  if (payload.rankClass && payload.rankClass.includes('rank-unreal')) {
    startRankSnowCanvas(container);
  }
}

/**
 * Renders the xmas-night-v (vertical) seasonal layout.
 *
 * @param {HTMLElement} container
 * @param {object} payload
 */
function renderXmasNightV(container, payload) {
  renderSeasonalLayout(container, payload, {
    isVertical: true,
    canvasClass: 'o-xmas-night-canvas',
    rankSnow: true
  });
  startXmasNightCanvas(container);
  if (payload.rankClass && payload.rankClass.includes('rank-unreal')) {
    startRankSnowCanvas(container);
  }
}

/**
 * Renders the silent-night-h (horizontal) seasonal layout.
 *
 * @param {HTMLElement} container
 * @param {object} payload
 */
function renderSilentNightH(container, payload) {
  renderSeasonalLayout(container, payload, {
    isVertical: false,
    canvasClass: 'o-silent-night-canvas',
    rankSnow: true
  });
  startSilentNightCanvas(container);
  if (payload.rankClass && payload.rankClass.includes('rank-unreal')) {
    startRankSnowCanvas(container);
  }
}

/**
 * Renders the silent-night-v (vertical) seasonal layout.
 *
 * @param {HTMLElement} container
 * @param {object} payload
 */
function renderSilentNightV(container, payload) {
  renderSeasonalLayout(container, payload, {
    isVertical: true,
    canvasClass: 'o-silent-night-canvas',
    rankSnow: true
  });
  startSilentNightCanvas(container);
  if (payload.rankClass && payload.rankClass.includes('rank-unreal')) {
    startRankSnowCanvas(container);
  }
}

/**
 * Renders the simplified-h (horizontal, no daily gain) layout into the given container.
 *
 * @param {HTMLElement} container
 * @param {{ rankDisplay: string, rankClass: string, currentElo: number, isNumberOne: boolean }} payload
 */
function renderSimplifiedH(container, { rankDisplay, rankClass, currentElo, promotionProgression, isNumberOne, isElite500 }) {
  container.innerHTML = `
    <div class="overlay-section left">
      <div class="o-rank-badge ${rankClass}">${rankDisplay}</div>
    </div>
    <div class="o-divider"></div>
    <div class="overlay-section right">
      <div class="o-elo-main">${formatEloMain(currentElo, promotionProgression)}</div>
    </div>
  `;
  if (isNumberOne) container.classList.add('is-number-one');
  else container.classList.remove('is-number-one');
  if (isElite500) container.classList.add('is-elite-500');
  else container.classList.remove('is-elite-500');
  container.classList.remove('hidden');
}

/**
 * Renders the simplified-v (vertical, no daily gain) layout into the given container.
 * Consistent with simplified-h: displays only rank badge and ELO, no next rank info.
 *
 * @param {HTMLElement} container
 * @param {{ rankDisplay: string, rankClass: string, currentElo: number, isNumberOne: boolean, isElite500: boolean }} payload
 */
function renderSimplifiedV(container, { rankDisplay, rankClass, currentElo, promotionProgression, isNumberOne, isElite500 }) {
  container.innerHTML = `
    <div class="overlay-section top">
      <div class="o-rank-badge ${rankClass}">${rankDisplay}</div>
    </div>
    <div class="o-divider-h"></div>
    <div class="overlay-section bottom">
      <div class="o-elo-main">${formatEloMain(currentElo, promotionProgression)}</div>
    </div>
  `;
  if (isNumberOne) container.classList.add('is-number-one');
  else container.classList.remove('is-number-one');
  if (isElite500) container.classList.add('is-elite-500');
  else container.classList.remove('is-elite-500');
  container.classList.remove('hidden');
}

// ─── Storm Disintegration Canvas ─────────────────────────────────────────────
/** @type {number|null} Animation frame ID for the active storm loop */
let _stormAnimId = null;
/** @type {Function|null} Resize handler to clean up */
let _stormResizeHandler = null;
/** @type {string|null} Unique ID of the active storm loop */
let _activeStormId = null;

/**
 * Stops the storm disintegration canvas animation loop and cleans up.
 */
function stopStormCanvas() {
  _activeStormId = null;
  if (_stormAnimId !== null) {
    window.cancelAnimationFrame(_stormAnimId);
    _stormAnimId = null;
  }
  if (_stormResizeHandler !== null) {
    window.removeEventListener('resize', _stormResizeHandler);
    _stormResizeHandler = null;
  }
}

/**
 * Starts the storm disintegration canvas animation loop inside the container.
 * Renders irregular ash flakes and dust peeling off and drifting in 3D (Thanos snap style).
 *
 * @param {HTMLElement} container - The active overlay container
 */
function startStormCanvas(container) {
  stopStormCanvas();
  if (document.hidden) return;

  const canvas = container.querySelector('.storm-canvas');
  if (!canvas) return;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const stormId = Math.random().toString(36).substring(2);
  _activeStormId = stormId;

  // Vertical layout has a taller canvas — boost riseSpeed so cadence feels equivalent to horizontal
  const isVertical = container.classList.contains('gokudera-v');
  const VERTICAL_SPEED_MULT = isVertical ? 1.25 : 1.0;

  const STORM_PARTICLE_COUNT = 160;
  const SOOT_COUNT = 30; // Separate ambient soot pool — never competes with tornado particles
  const targets = [
    { sel: '.o-rank-badge',            share: 0.22 },
    { sel: '.o-elo-main',              share: 0.30 },
    { sel: '.o-next-rank',             share: 0.23 },
    { sel: '.o-elo-daily',             share: 0.21 },
    { sel: '.o-divider, .o-divider-h', share: 0.04 }
  ];

  const activeTargets = [];
  targets.forEach(t => {
    const el = container.querySelector(t.sel);
    if (el) activeTargets.push({ el, share: t.share, sel: t.sel });
  });

  let rects = [];
  const updateSize = () => {
    canvas.width = container.clientWidth;
    canvas.height = container.clientHeight;
    const cRect = canvas.getBoundingClientRect();
    rects = activeTargets.map(t => {
      const r = t.el.getBoundingClientRect();
      return {
        left: r.left - cRect.left,
        top: r.top - cRect.top,
        width: r.width,
        height: r.height,
        share: t.share,
        selector: t.sel
      };
    }).filter(t => t.width > 0 && t.height > 0);
  };
  updateSize();
  _stormResizeHandler = updateSize;
  window.addEventListener('resize', _stormResizeHandler);

  // Helper to create a single particle
  const createParticle = (rectList, isAmbient = false) => {
    if (rectList.length === 0) return null;

    const cx = canvas.width / 2;
    const phase = Math.random() * Math.PI * 2;
    const phaseSpeed = 0.1155 + Math.random() * 0.063;
    const isBorder = Math.random() < 0.15; // 15% particles peel off the borders
    let isLeft = false;

    let ry = 0;
    let rx = 0;
    let r = 0;
    if (isBorder) {
      ry = Math.random() * canvas.height;
      isLeft = Math.random() < 0.30; // 30% on the left, 70% on the right (avoiding Unreal badge pollution)
      rx = isLeft ? (3 + Math.random() * 5) : (canvas.width - 3 - Math.random() * 5);
    } else {
      ry = isAmbient ? Math.random() * (canvas.height + 15) : (canvas.height + 15);
      const progressVal = Math.max(0, (canvas.height - ry) / (canvas.height || 1));
      r = (12 + progressVal * 24) + Math.sin(ry * 0.06) * 5;
      rx = cx + Math.sin(phase) * r;
    }

    const randLayer = Math.random();
    let layer = 1; // midground (70%)
    if (randLayer < 0.25) {
      layer = 0; // background (25%)
    } else if (randLayer > 0.95) {
      layer = 2; // foreground (5%)
    }

    let size = 0.75 + Math.random() * 1.1;
    if (isBorder) {
      size = 0.5 + Math.random() * 0.5; // very small particles
    }
    if (layer === 0) {
      size *= 0.5;
    } else if (layer === 2) {
      size *= 2.2;
    }

    const vertices = [];
    const faces = [];

    const w = size / 2;
    vertices.push(
      { x: -w, y: -w, z: -w },
      { x:  w, y: -w, z: -w },
      { x:  w, y:  w, z: -w },
      { x: -w, y:  w, z: -w },
      { x: -w, y: -w, z:  w },
      { x:  w, y: -w, z:  w },
      { x:  w, y:  w, z:  w },
      { x: -w, y:  w, z:  w }
    );
    faces.push(
      { indices: [0, 1, 2, 3], shade: 0.85 }, // Front
      { indices: [5, 4, 7, 6], shade: 0.65 }, // Back
      { indices: [4, 5, 1, 0], shade: 1.00 }, // Top
      { indices: [3, 2, 6, 7], shade: 0.50 }, // Bottom
      { indices: [4, 0, 3, 7], shade: 0.75 }, // Left
      { indices: [1, 5, 6, 2], shade: 0.90 }  // Right
    );

    // Suction physics: border particles start at rest — vortex force accelerates them inward
    let vx = isBorder ? 0 : (0.8 + Math.random() * 0.8);
    if (!isBorder) {
      vx *= (Math.random() < 0.5 ? -1 : 1);
    }
    let vy = -0.15 + Math.random() * 0.3;
    let decay = 0.0033 + Math.random() * 0.0033;

    if (layer === 0) {
      vx *= 0.45;
      vy *= 0.45;
      decay *= 0.65;
    } else if (layer === 2) {
      vx *= 1.8;
      vy *= 1.8;
      decay *= 2.2;
    }

    const rotX = Math.random() * Math.PI * 2;
    const rotY = Math.random() * Math.PI * 2;
    const vRotX = (Math.random() - 0.5) * 0.1575;
    const vRotY = (Math.random() - 0.5) * 0.1575;

    const life = isAmbient ? Math.random() : 1.0;

    const fillRGB = { r: 255, g: 30, b: 60 };
    const strokeRGB = { r: 244, g: 63, b: 94 };
    const history = [];
    // Border particles use force-based suction — pullFactor only applies to tornado particles
    const pullFactor = isBorder ? 0 : 0.399;

    if (isBorder) {
      decay *= 1.35;
    }

    return {
      x: rx,
      y: ry,
      z: Math.cos(phase) * r,
      vx,
      vy,
      size,
      vertices,
      faces,
      rotX,
      rotY,
      vRotX,
      vRotY,
      phase,
      phaseSpeed,
      life,
      decay,
      fillRGB,
      strokeRGB,
      isAmbient,
      isBorder,
      borderDir: isBorder ? (isLeft ? 1 : -1) : 0, // fixed birth direction — never reverses
      layer,
      history,
      pullFactor
    };
  };

  // Separate helper: creates a single ambient soot particle (simple 2D dot, no 3D cube)
  // Physics tuned for air/smoke behaviour: variable bursts, strong upward drift, rapid dissipation.
  const createSootParticle = () => {
    const windDir = Math.random() < 0.70 ? 1 : -1;
    // Burst speed: most particles are slow, a few get a strong gust kick
    const burstMult = Math.random() < 0.15 ? (1.8 + Math.random() * 1.4) : 1.0;
    const baseVx = windDir * (0.08 + Math.random() * 0.35) * burstMult;
    // Strong upward rise — smoke rises, doesn't slide sideways
    const baseVy = -(0.18 + Math.random() * 0.55);
    return {
      x: Math.random() * canvas.width,
      y: canvas.height * 0.2 + Math.random() * canvas.height * 0.8,
      vx: baseVx,
      vy: baseVy,
      // Acceleration accumulators for turbulent gusts
      ax: 0,
      ay: 0,
      // High-frequency wobble uses two overlapping phases for chaos
      wobbleOffset: Math.random() * Math.PI * 2,
      wobbleOffset2: Math.random() * Math.PI * 2,
      wobbleFreq: 0.003 + Math.random() * 0.006,
      wobbleFreq2: 0.009 + Math.random() * 0.012,
      wobbleAmp: 0.12 + Math.random() * 0.28,
      size: 0.7 + Math.random() * 1.0,
      // Short life — air particles dissipate fast
      life: 0.4 + Math.random() * 0.6,
      windDir
    };
  };

  let particles = [];
  for (let i = 0; i < STORM_PARTICLE_COUNT; i++) {
    const p = createParticle(rects, true);
    if (p) particles.push(p);
  }

  let sootParticles = [];
  for (let i = 0; i < SOOT_COUNT; i++) {
    sootParticles.push(createSootParticle());
  }

  let lastTime = window.performance.now();
  const tick = () => {
    if (!canvas.isConnected || _activeStormId !== stormId) {
      return;
    }
    const now = window.performance.now();
    let dt = (now - lastTime) / 16.666;
    if (dt < 0) dt = 0;
    if (dt > 3.0) dt = 1.0; // clamp to prevent jumps on tab wake
    lastTime = now;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // 0. Soot Pass — rendered first (behind tornado), simple 2D circles, no filter
    // Air physics: chaotic high-frequency turbulence + strong vertical rise.
    ctx.filter = 'none';
    sootParticles.forEach((s, i) => {
      // Two-layer turbulence: a slow drift layer + a fast chaotic jitter layer
      const turb1 = Math.sin(now * s.wobbleFreq  + s.wobbleOffset)  * s.wobbleAmp;
      const turb2 = Math.cos(now * s.wobbleFreq2 + s.wobbleOffset2) * s.wobbleAmp * 0.5;
      const turbX = (turb1 + turb2) * s.windDir;

      // Gravity-like vertical deceleration as particle rises (buoyancy fades at top)
      s.vy += 0.004 * dt; // slight drag — air particle slows as it climbs

      s.x += (s.vx + turbX) * dt;
      s.y += s.vy * dt;

      // Rapid dissipation: faster decay than liquid (was 0.0012, now 3-5× faster)
      s.life -= (0.004 + Math.random() * 0.002) * dt;

      if (s.life <= 0 || s.x > canvas.width + 12 || s.x < -12 || s.y < -10) {
        sootParticles[i] = createSootParticle();
        // Respawn spread across bottom half so upward rise reads clearly
        sootParticles[i].x = Math.random() * canvas.width;
        sootParticles[i].y = canvas.height * 0.5 + Math.random() * canvas.height * 0.5;
        return;
      }

      // Alpha tapers in AND out: fade-in at birth, fade-out near death
      const fadeIn  = Math.min(1, (1 - s.life) * 6);   // first ~16% of life
      const fadeOut = Math.min(1, s.life * 5);           // last  ~20% of life
      const sootAlpha = Math.min(fadeIn, fadeOut) * 0.18;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.size, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(180, 20, 20, ${sootAlpha})`;
      ctx.fill();
    });

    // Continuous individual emission
    if (rects.length > 0 && particles.length < STORM_PARTICLE_COUNT) {
      if (Math.random() < 0.65) {
        const p = createParticle(rects, false);
        if (p) particles.push(p);
      }
    }

    // 1. Update Phase
    particles.forEach((p, idx) => {
      p.life -= p.decay * dt;

      if (p.life <= 0) {
        if (p.isAmbient) {
          const newP = createParticle(rects, true);
          if (newP) particles[idx] = newP;
        } else {
          particles[idx] = null;
        }
        return;
      }

      // Moving storm vortex center (tornado eye) sways slowly for fluid, natural drift
      const cx = canvas.width / 2 + Math.sin(now * 0.0002625) * 80;

      // Tornado vertical rise speed (slowed down slightly for smooth visible loops)
      const riseSpeed = (0.273 + Math.random() * 0.168) * VERTICAL_SPEED_MULT;
      p.y -= riseSpeed * dt;

      // Funnel radius grows as the particle rises, styled as a wavy twisting cylinder
      const progress = Math.max(0, (canvas.height - p.y) / (canvas.height || 1));
      const funnelRadius = (12 + progress * 24) + Math.sin(p.y * 0.06 + now * 0.00315) * 5;

      // Increment angular phase (swirl slightly faster near the top to prevent edge clustering)
      p.phase += p.phaseSpeed * (1.0 + progress * 0.65) * dt;

      // Target 3D coordinates of orbit
      const targetX = cx + Math.sin(p.phase) * funnelRadius;
      const targetZ = Math.cos(p.phase) * funnelRadius;

      // x-movement: border = age-based velocity (slow at birth, fast at death);
      //             since particles spawn at edge (life=1) and die near center (life≈0),
      //             the visual reads: distant=slow, near=fast (natural suction feel)
      if (p.isBorder) {
        const ageProgress = 1 - p.life;             // 0=freshly spawned → 1=about to die
        const baseSpeed = 1.26 + ageProgress * 3.15; // 1.26→4.41 px/frame over lifetime
        p.x += p.borderDir * baseSpeed * dt;        // fixed birth direction — never reverses at center
        // Absorption zone: rapid fade when entering the tornado eye (~30px radius)
        if (Math.abs(p.x - cx) < 30) {
          p.life -= 0.08 * dt;
        }
      } else {
        const pull = p.pullFactor || 0.38;
        p.x += (targetX - p.x) * pull * dt;
      }
      p.z = p.z || 0;
      p.z += (targetZ - p.z) * (p.pullFactor || 0.38) * dt;

      // Add high-frequency Curl Noise local turbulence to make it organic and wind-blown
      const t = now * 0.007;
      const scale = 0.02;
      const curlX = Math.sin(p.y * scale + t) * Math.cos(p.x * scale * 0.8 - t) * 1.89;
      const curlY = Math.cos(p.x * scale + t) * Math.sin(p.y * scale * 0.8 - t) * 0.84;
      // Border particles: zero vertical curl so riseSpeed governs y cleanly (no up/down wobble)
      const curlScaleX = p.isBorder ? 0.1 : 1.0;
      const curlScaleY = p.isBorder ? 0.0 : 1.0;

      p.x += curlX * curlScaleX * dt;
      p.y += curlY * curlScaleY * dt;

      // Accelerated decay when particle exits the top of the canvas
      if (p.y < 0) {
        p.life -= 0.05 * dt;
      }

      // Dynamically assign layer based on z-depth for volumetric rendering compatibility
      if (p.z < -40) {
        p.layer = 0; // background
      } else if (p.z > 60) {
        p.layer = 2; // foreground
      } else {
        p.layer = 1; // midground
      }

      // Update history for Midground trails
      if (p.layer === 1) {
        p.history.push({ x: p.x, y: p.y });
        if (p.history.length > 10) {
          p.history.shift();
        }
      }
    });

    particles = particles.filter(p => p !== null);

    // 2. Depth Sort Phase (Background first, then Midground, then Foreground)
    const renderQueue = [...particles].sort((a, b) => a.layer - b.layer);

    // 3. Render Phase
    renderQueue.forEach(p => {
      let opacity = 0;
      if (p.life > 0.15) {
        opacity = 0.40; // Lowered opacity for text readability and elegance
      } else {
        opacity = (p.life / 0.15) * 0.40;
      }
      if (p.layer === 0) {
        opacity *= 0.15;
      } else if (p.layer === 2) {
        opacity *= 0.30;
      }

      const sizeMultiplier = Math.max(0.1, p.life);

      p.rotX += p.vRotX * dt;
      p.rotY += p.vRotY * dt;

      const cosX = Math.cos(p.rotX);
      const sinX = Math.sin(p.rotX);
      const cosY = Math.cos(p.rotY);
      const sinY = Math.sin(p.rotY);

      // Project vertices
      const projectedVertices = p.vertices.map(pt => {
        const x0 = pt.x * sizeMultiplier;
        const y0 = pt.y * sizeMultiplier;
        const z0 = pt.z * sizeMultiplier;

        const y1 = y0 * cosX - z0 * sinX;
        const z1 = y0 * sinX + z0 * cosX;

        const x2 = x0 * cosY + z1 * sinY;
        const z2 = -x0 * sinY + z1 * cosY;

        const finalX = x2;
        const finalY = y1;

        const perspectiveFactor = 300 / (300 - z2);
        return {
          x: p.x + finalX * perspectiveFactor,
          y: p.y + finalY * perspectiveFactor,
          z: z2
        };
      });

      // Compute avgZ for each face
      p.faces.forEach(f => {
        let sumZ = 0;
        f.indices.forEach(vIdx => {
          sumZ += projectedVertices[vIdx].z;
        });
        f.avgZ = sumZ / f.indices.length;
      });

      // Painter's algorithm sort
      const sortedFaces = [...p.faces].sort((a, b) => a.avgZ - b.avgZ);

      // Apply Layer Blur
      if (p.layer === 0) {
        ctx.filter = 'blur(1.5px)';
      } else if (p.layer === 2) {
        ctx.filter = 'blur(4px)';
      } else {
        ctx.filter = 'none';
      }

      // Draw trails (tapering glowing ribbon) for Midground particles
      if (p.layer === 1 && p.history.length > 1) {
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';

        for (let h = 1; h < p.history.length; h++) {
          const p1 = p.history[h - 1];
          const p2 = p.history[h];
          const progress = h / p.history.length; // 0 to 1
          const segWidth = 0.2 + progress * 1.0; // Thinner lines

          // Thermodynamic trail colors (strictly red/crimson storm flame)
          let rgb = '220, 38, 38'; // mid-life intense red
          if (p.life > 0.8) {
            rgb = '255, 80, 80';   // birth glowing light crimson
          } else if (p.life < 0.3) {
            rgb = '130, 20, 25';   // death cooling smoldering dark red
          }

          // Pass 1: Wider soft glow
          ctx.beginPath();
          ctx.moveTo(p1.x, p1.y);
          ctx.lineTo(p2.x, p2.y);
          ctx.strokeStyle = `rgba(${rgb}, ${opacity * 0.18 * progress})`;
          ctx.lineWidth = segWidth * 2.5;
          ctx.stroke();

          // Pass 2: Thinner bright core
          ctx.beginPath();
          ctx.moveTo(p1.x, p1.y);
          ctx.lineTo(p2.x, p2.y);
          ctx.strokeStyle = `rgba(${rgb}, ${opacity * 0.45 * progress})`;
          ctx.lineWidth = segWidth;
          ctx.stroke();
        }
      }

      // Thermodynamic Color Cycle (Birth -> Life -> Death)
      let topColor = '';
      let frontColor = '';
      let sideColor = '';
      let strokeColor = '';

      if (p.life > 0.8) {
        // Birth: Incandescent glowing crimson red (highly energetic)
        topColor = `rgba(255, 80, 80, ${opacity})`;
        frontColor = `rgba(239, 68, 68, ${opacity})`;
        sideColor = `rgba(185, 28, 28, ${opacity})`;
        strokeColor = `rgba(255, 120, 120, ${opacity})`;
      } else if (p.life > 0.3) {
        // Mid-life: Intense burning red/crimson
        topColor = `rgba(220, 38, 38, ${opacity})`;
        frontColor = `rgba(185, 28, 28, ${opacity})`;
        sideColor = `rgba(127, 29, 29, ${opacity})`;
        strokeColor = `rgba(239, 68, 68, ${opacity})`;
      } else {
        // Death: Cooling charcoal/dark-crimson ash (smoldering ember)
        topColor = `rgba(40, 10, 12, ${opacity})`;
        frontColor = `rgba(30, 8, 10, ${opacity})`;
        sideColor = `rgba(20, 5, 5, ${opacity})`;
        strokeColor = `rgba(153, 27, 27, ${opacity * 0.15})`;
      }

      // Draw faces
      sortedFaces.forEach(f => {
        ctx.beginPath();
        f.indices.forEach((vIdx, ptIdx) => {
          const pt = projectedVertices[vIdx];
          if (ptIdx === 0) {
            ctx.moveTo(pt.x, pt.y);
          } else {
            ctx.lineTo(pt.x, pt.y);
          }
        });
        ctx.closePath();

        let colorStr = '';
        if (f.shade === 1.00) {
          colorStr = topColor;
        } else if (f.shade === 0.85) {
          colorStr = frontColor;
        } else {
          colorStr = sideColor;
        }

        ctx.fillStyle = colorStr;
        ctx.fill();

        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = 0.8;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.stroke();
      });
    });

    ctx.filter = 'none'; // reset filter
    particles = particles.filter(p => p !== null);
    _stormAnimId = window.requestAnimationFrame(tick);
  };

  _stormAnimId = window.requestAnimationFrame(tick);
}
// ─────────────────────────────────────────────────────────────────────────────

// ─── Yamamoto Rain Canvas ────────────────────────────────────────────────────
/** @type {number|null} Animation frame ID for the active rain loop */
let _rainAnimId = null;
/** @type {Function|null} Resize handler to clean up */
let _rainResizeHandler = null;
/** @type {string|null} Unique ID of the active rain loop */
let _activeRainId = null;

/**
 * Stops the rain canvas animation loop and cleans up.
 */
function stopRainCanvas() {
  _activeRainId = null;
  if (_rainAnimId !== null) {
    window.cancelAnimationFrame(_rainAnimId);
    _rainAnimId = null;
  }
  if (_rainResizeHandler !== null) {
    window.removeEventListener('resize', _rainResizeHandler);
    _rainResizeHandler = null;
  }
}

/**
 * Starts the rain canvas animation loop inside the container.
 *
 * @param {HTMLElement} container - The active overlay container
 */
function startRainCanvas(container) {
  stopRainCanvas();
  if (document.hidden) return;

  const canvas = container.querySelector('.rain-canvas');
  if (!canvas) return;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const rainId = Math.random().toString(36).substring(2);
  _activeRainId = rainId;

  // Track window resize to keep canvas matching the container dimensions
  let containerHeight = 0;
  const updateSize = () => {
    canvas.width = container.clientWidth;
    canvas.height = container.clientHeight;
    containerHeight = container.clientHeight;
  };
  updateSize();
  _rainResizeHandler = updateSize;
  window.addEventListener('resize', _rainResizeHandler);

  // Initialize rain drops: 64 drops for horizontal, ~39 for vertical
  const isVertical = container.classList.contains('yamamoto-v');
  const dropCount = isVertical ? 39 : 64;
  // Vertical layout has a taller canvas — boost speed so cadence feels equivalent to horizontal
  const VERTICAL_SPEED_MULT = isVertical ? 1.25 : 1.0;
  const drops = [];

  // Create a rain drop
  const createDrop = (initialY = false) => {
    const layer = Math.floor(Math.random() * 3); // 0 = background, 1 = midground, 2 = foreground
    let vy = 0, length = 0, opacity = 0;

    switch (layer) {
      case 0: // background (distant, slow, thin)
        vy = (0.3 + Math.random() * 0.15) * 5.36 * VERTICAL_SPEED_MULT;
        length = 2.5 + Math.random() * 1.0;
        opacity = 0.12 + Math.random() * 0.08;
        break;
      case 1: // midground (medium)
        vy = (0.55 + Math.random() * 0.2) * 5.36 * VERTICAL_SPEED_MULT;
        length = 4.5 + Math.random() * 1.5;
        opacity = 0.24 + Math.random() * 0.08;
        break;
      case 2: // foreground (close, slower, thick)
        vy = (0.85 + Math.random() * 0.3) * 5.36 * VERTICAL_SPEED_MULT;
        length = 6.5 + Math.random() * 2.0;
        opacity = 0.35 + Math.random() * 0.10;
        break;
    }

    return {
      x: Math.random() * canvas.width,
      y: initialY ? Math.random() * containerHeight : -20 - Math.random() * 30,
      vy,
      length,
      opacity,
      layer
    };
  };

  // Populate initial drops
  for (let i = 0; i < dropCount; i++) {
    drops.push(createDrop(true));
  }

  // Active ripples list
  let ripples = [];

  const spawnSplash = (x, y) => {
    // Spawn expanding ripple (puddle)
    ripples.push({
      x,
      y,
      maxR: 14 + Math.random() * 5, // final width radius matching scaleX(3.5)
      life: 20, // matches the 0.33s (20 frames at 60fps) visible window
      maxLife: 20
    });
  };

  let lastTime = window.performance.now();
  // Animation frame loop
  const frame = () => {
    if (!canvas.isConnected || _activeRainId !== rainId) {
      return;
    }
    const now = window.performance.now();
    let dt = (now - lastTime) / 16.666;
    if (dt < 0) dt = 0;
    if (dt > 3.0) dt = 1.0; // clamp to prevent jumps on tab wake
    lastTime = now;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Clip all drawing to the canvas bounds so drops never visually overflow
    // the container (yamamoto containers use overflow:visible for glow effects).
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, canvas.width, canvas.height);
    ctx.clip();

    // Update and draw drops
    drops.forEach((d) => {
      d.y += d.vy * dt;

      // Reset drop if it exits bottom of the visible container
      if (d.y > containerHeight) {
        if (Math.random() < 0.14) { // 14% chance to spawn a ripple for a serene, uncluttered vibe
          spawnSplash(d.x, containerHeight);
        }
        Object.assign(d, createDrop(false));
      }

      // Draw drop line (perfectly vertical)
      ctx.beginPath();
      ctx.strokeStyle = `rgba(34, 211, 238, ${d.opacity})`;
      ctx.lineWidth = d.layer === 2 ? 1.5 : 1.0;
      ctx.moveTo(d.x, d.y);
      ctx.lineTo(d.x, d.y - d.length);
      ctx.stroke();
    });

    // Update and draw ripples (puddles)
    ripples = ripples.filter((r) => {
      r.life -= dt;
      if (r.life <= 0) return false;

      const progress = 1 - (r.life / r.maxLife); // 0 to 1

      // Interpolate radiusX and radiusY matching the original CSS scale keyframes
      const radiusX = 2 + (r.maxR - 2) * progress;
      const radiusY = 1.5 + (r.maxR * 0.314 - 1.5) * progress;

      // Interpolate alpha matching the original CSS opacity decay curve
      let alpha = 0;
      if (progress <= 0.6) {
        alpha = 0.65 - 0.51 * (progress / 0.6);
      } else {
        alpha = 0.14 * (1 - (progress - 0.6) / 0.4);
      }

      ctx.beginPath();
      ctx.strokeStyle = `rgba(34, 211, 238, ${alpha})`;
      ctx.lineWidth = 1.0;
      // Draw ellipse with bottom edge pinned slightly inside containerHeight (matching transform-origin: center bottom)
      ctx.ellipse(r.x, containerHeight - radiusY - 3, radiusX, radiusY, 0, 0, Math.PI * 2);
      ctx.stroke();
      return true;
    });

    ctx.restore(); // Release canvas clip
    _rainAnimId = window.requestAnimationFrame(frame);
  };

  _rainAnimId = window.requestAnimationFrame(frame);
}
// ─────────────────────────────────────────────────────────────────────────────

// ─── Tsuna Rank Flame Canvas ─────────────────────────────────────────────────
/** @type {number|null} */
let _rankFlameAnimId = null;
/** @type {Function|null} */
let _rankFlameResizeHandler = null;
/** @type {string|null} */
let _activeRankFlameId = null;

/**
 * Stops the rank flame animation loop and cleans up.
 */
function stopRankFlameCanvas() {
  _activeRankFlameId = null;
  if (_rankFlameAnimId !== null) {
    window.cancelAnimationFrame(_rankFlameAnimId);
    _rankFlameAnimId = null;
  }
  if (_rankFlameResizeHandler !== null) {
    window.removeEventListener('resize', _rankFlameResizeHandler);
    _rankFlameResizeHandler = null;
  }
}

/**
 * Starts the rank flame canvas animation for Unreal badge on Tsuna theme.
 *
 * @param {HTMLElement} container
 */
function startRankFlameCanvas(container) {
  stopRankFlameCanvas();
  if (document.hidden) return;

  const canvas = container.querySelector('.o-rank-flame-canvas');
  if (!canvas) return;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const flameId = Math.random().toString(36).substring(2);
  _activeRankFlameId = flameId;

  const badge = canvas.parentElement;

  const updateSize = () => {
    const badgeW = badge.offsetWidth || badge.clientWidth || 80;
    const badgeH = badge.offsetHeight || badge.clientHeight || 20;
    canvas.width = badgeW + 20;
    canvas.height = badgeH + 45;
  };
  updateSize();
  _rankFlameResizeHandler = updateSize;
  window.addEventListener('resize', _rankFlameResizeHandler);

  const sparks = [];
  const MAX_SPARKS = 25;
  let lastTime = window.performance.now();

  const frame = (now) => {
    if (!canvas.isConnected || _activeRankFlameId !== flameId) return;

    let dt = (now - lastTime) / 16.666;
    if (dt < 0) dt = 0;
    if (dt > 3.0) dt = 1.0;
    lastTime = now;

    const W = canvas.width;
    const H = canvas.height;
    const letterTopY = 35;
    const activeTextW = W - 30;
    const startTextX = 15;

    ctx.clearRect(0, 0, W, H);

    if (Math.random() < 0.25 * dt && sparks.length < MAX_SPARKS) {
      sparks.push({
        x: startTextX + Math.random() * activeTextW,
        y: letterTopY + Math.random() * (H - 45),
        vx: (Math.random() - 0.5) * 0.35,
        vy: -0.32 - Math.random() * 0.55,
        size: 0.7 + Math.random() * 1.1,
        alpha: 1.0,
        decay: 0.012 + Math.random() * 0.012,
        seed: Math.random() * 100,
        speed: 0.018 + Math.random() * 0.012,
        colorType: Math.random()
      });
    }

    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i];
      s.x += s.vx * dt + Math.sin(now * s.speed + s.seed) * 0.15 * dt;
      s.y += s.vy * dt;
      s.alpha -= s.decay * dt;

      if (s.alpha <= 0 || s.y < 0) {
        sparks.splice(i, 1);
        continue;
      }

      ctx.beginPath();
      ctx.arc(s.x, s.y, s.size, 0, Math.PI * 2);

      let fillStyle = `rgba(255, 190, 50, ${s.alpha.toFixed(2)})`;
      if (s.colorType < 0.2) {
        fillStyle = `rgba(255, 245, 210, ${s.alpha.toFixed(2)})`;
      } else if (s.colorType > 0.85) {
        fillStyle = `rgba(255, 110, 0, ${s.alpha.toFixed(2)})`;
      }

      ctx.fillStyle = fillStyle;
      ctx.fill();
    }

    _rankFlameAnimId = window.requestAnimationFrame(frame);
  };

  _rankFlameAnimId = window.requestAnimationFrame(frame);
}

// ─── Tsuna Real Curtain Aurora Canvas ────────────────────────────────────────
/** @type {number|null} Animation frame ID for the active aurora loop */
let _auroraAnimId = null;
/** @type {Function|null} Resize handler to clean up */
let _auroraResizeHandler = null;
/** @type {string|null} Unique ID of the active aurora loop */
let _activeAuroraId = null;

/**
 * Stops the aurora canvas animation loop and cleans up.
 */
function stopAuroraCanvas() {
  _activeAuroraId = null;
  if (_auroraAnimId !== null) {
    window.cancelAnimationFrame(_auroraAnimId);
    _auroraAnimId = null;
  }
  if (_auroraResizeHandler !== null) {
    window.removeEventListener('resize', _auroraResizeHandler);
    _auroraResizeHandler = null;
  }
}

// Calibrated realistic curtain parameters for Tsuna theme
const TSUNA_AURORA_H = [
  {
    center: 0.52, amp: 0.2, k: 12.5, phase: -5.06, start: 0.01, end: 0.96,
    rayHeight: 35, raySpread: 2, filamentDensity: 65, brightness: 2.25, baseGlow: 0.06,
    layers: 4, freqVar: 0.35, warp: 0.04, ampVar: 0.2, speed: 0.26, warpSpeed: 0.18, seed: 10
  },
  {
    center: 0.89, amp: 0.06, k: 25, phase: 3.03, start: 0.04, end: 1,
    rayHeight: 32, raySpread: 2, filamentDensity: 54, brightness: 3.25, baseGlow: 0.06,
    layers: 2, freqVar: 0.44, warp: 0.026, ampVar: 0.1, speed: 0.28, warpSpeed: 0.16, seed: 9
  }
];

const TSUNA_AURORA_V = [
  {
    center: 0.4, amp: 0.07, k: 21.7, phase: -1, start: 0, end: 1,
    rayHeight: 45, raySpread: 25, filamentDensity: 65, brightness: 2.2, baseGlow: 0.1,
    layers: 3, freqVar: 0.2, warp: 0.025, ampVar: 0.35, speed: 0.2, warpSpeed: 0.22, seed: 1.5
  },
  {
    center: 0.74, amp: 0.08, k: 25, phase: 1.22, start: 0, end: 1,
    rayHeight: 35, raySpread: 29, filamentDensity: 71, brightness: 2.95, baseGlow: 0.04,
    layers: 3, freqVar: 0.2, warp: 0.016, ampVar: 0.16, speed: 0.2, warpSpeed: 0.24, seed: 8.3
  }
];

const AURORA_RATIOS = [1.0, 1.618, 0.543, 2.37];
const AURORA_WEIGHTS = [1.0, 0.45, 0.6, 0.3];
const AURORA_SEEDS = [0, 1.8, 3.9, 2.7];

function getCurtainBase(cfg, u, t, H) {
  const ws = t * cfg.warpSpeed;
  const uw = u + cfg.warp * Math.sin(u * 5.8 + ws + cfg.seed);

  let sum = 0, wsum = 0;
  for (let i = 0; i < cfg.layers; i++) {
    const fm = 1 + cfg.freqVar * Math.sin(t * cfg.speed * (0.35 + i * 0.2) + AURORA_SEEDS[i] + cfg.seed);
    const k = cfg.k * AURORA_RATIOS[i] * fm;
    const phase = i === 0 ? cfg.phase : AURORA_SEEDS[i] * 2.1 + cfg.seed;
    const drift = t * cfg.speed * (i % 2 ? -0.5 : 0.4) * (1 + i * 0.25);
    sum += AURORA_WEIGHTS[i] * Math.sin(k * (uw - 0.5) + phase + drift);
    wsum += AURORA_WEIGHTS[i];
  }
  const waveNorm = sum / wsum;
  const am = 1 - cfg.ampVar * 0.5 * (1 + Math.sin(u * 4.2 + t * cfg.speed * 0.3 + cfg.seed));
  const yNorm = cfg.center + cfg.amp * am * waveNorm;
  return Math.min(0.95, Math.max(0.15, yNorm)) * H;
}

/**
 * Starts the aurora canvas animation inside the container.
 * Renders: ethereal vertical light curtain filaments, smooth base ribbon and warm twinkling stars.
 *
 * @param {HTMLElement} container - The active overlay container
 */
function startAuroraCanvas(container) {
  stopAuroraCanvas();
  if (document.hidden) return;

  const canvas = container.querySelector('.aurora-canvas');
  if (!canvas) return;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const auroraId = Math.random().toString(36).substring(2);
  _activeAuroraId = auroraId;

  const updateSize = () => {
    canvas.width  = container.clientWidth;
    canvas.height = container.clientHeight;
  };
  updateSize();
  _auroraResizeHandler = updateSize;
  window.addEventListener('resize', _auroraResizeHandler);

  const isVertical = container.classList.contains('tsuna-v');
  const waveConfigs = isVertical ? TSUNA_AURORA_V : TSUNA_AURORA_H;

  const STAR_COUNT = isVertical ? 35 : 50;
  const stars = Array.from({ length: STAR_COUNT }, () => ({
    x: Math.random(),
    y: Math.random(),
    size: 0.3 + Math.random() * 0.7,
    baseAlpha: 0.10 + Math.random() * 0.35,
    twinkleOff: Math.random() * Math.PI * 2,
    twinkleFreq: 0.0006 + Math.random() * 0.0012
  }));

  let lastTime = window.performance.now();
  let simTime = 0;

  const drawCurtainBand = (cfg, t, W, H) => {
    const { start: uStart, end: uEnd, brightness, rayHeight, raySpread, filamentDensity, baseGlow } = cfg;
    if (uEnd <= uStart) return;

    const spanPx = (uEnd - uStart) * W;
    const stepPx = Math.max(1.2, W / 240);
    const totalSteps = Math.floor(spanPx / stepPx);

    for (let i = 0; i <= totalSteps; i++) {
      const px = uStart * W + i * stepPx;
      const u = px / W;
      const baseY = getCurtainBase(cfg, u, t, H);

      const edgeFade = Math.min((u - uStart) / 0.08, 1.0) * Math.min((uEnd - u) / 0.08, 1.0);
      if (edgeFade <= 0.001) continue;

      const foldNoise = Math.sin(u * filamentDensity + t * cfg.speed * 1.5)
                        * Math.cos(u * (filamentDensity * 0.43) - t * cfg.speed * 0.8);
      const intensity = Math.pow(Math.max(0, 0.45 + 0.55 * foldNoise), 1.8);

      const hLocal = Math.max(12, rayHeight + Math.sin(u * 16.0 + t * 0.6 + cfg.seed) * raySpread * (0.6 + 0.4 * intensity));
      const pyTop = baseY - hLocal;

      const alphaBase = Math.min(0.65, 0.16 * brightness * edgeFade * (0.5 + 0.9 * intensity));

      const grad = ctx.createLinearGradient(px, baseY, px, pyTop);
      grad.addColorStop(0.00, `rgba(255, 195, 60, ${alphaBase.toFixed(3)})`);
      grad.addColorStop(0.18, `rgba(255, 145, 15, ${(alphaBase * 0.85).toFixed(3)})`);
      grad.addColorStop(0.55, `rgba(220, 80, 0, ${(alphaBase * 0.35).toFixed(3)})`);
      grad.addColorStop(0.85, `rgba(160, 40, 0, ${(alphaBase * 0.10).toFixed(3)})`);
      grad.addColorStop(1.00, 'rgba(120, 30, 0, 0)');

      ctx.beginPath();
      ctx.moveTo(px, baseY);
      ctx.lineTo(px, pyTop);
      ctx.strokeStyle = grad;
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }

    if (baseGlow > 0.01) {
      const glowPasses = [
        { width: 18, alpha: 0.08 * brightness * baseGlow, color: '255, 130, 20' },
        { width: 7,  alpha: 0.18 * brightness * baseGlow, color: '255, 185, 50' },
        { width: 2.2, alpha: 0.40 * brightness * baseGlow, color: '255, 235, 140' }
      ];

      glowPasses.forEach(gp => {
        ctx.beginPath();
        let first = true;
        for (let u = uStart; u <= uEnd; u += 0.008) {
          const px = u * W;
          const py = getCurtainBase(cfg, u, t, H);
          if (first) { ctx.moveTo(px, py); first = false; }
          else { ctx.lineTo(px, py); }
        }
        ctx.strokeStyle = `rgba(${gp.color}, ${gp.alpha.toFixed(3)})`;
        ctx.lineWidth = gp.width;
        ctx.stroke();
      });
    }
  };

  const frame = (now) => {
    if (!canvas.isConnected || _activeAuroraId !== auroraId) return;

    let dt = (now - lastTime) / 1000;
    if (dt < 0)   dt = 0;
    if (dt > 0.1) dt = 0.016;
    lastTime = now;
    simTime += dt;

    const W = canvas.width;
    const H = canvas.height;

    ctx.clearRect(0, 0, W, H);

    // 1. Stars background
    stars.forEach(s => {
      const twinkle = 0.65 + 0.35 * Math.sin(now * s.twinkleFreq + s.twinkleOff);
      ctx.beginPath();
      ctx.arc(s.x * W, s.y * H, s.size, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255, 235, 200, ${(s.baseAlpha * twinkle).toFixed(3)})`;
      ctx.fill();
    });

    // 2. Realistic Aurora Light Curtain (Additive glow)
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'butt';
    waveConfigs.forEach(cfg => drawCurtainBand(cfg, simTime, W, H));
    ctx.restore();

    _auroraAnimId = window.requestAnimationFrame(frame);
  };

  _auroraAnimId = window.requestAnimationFrame(frame);
}
// ─────────────────────────────────────────────────────────────────────────────

// ─── Lambo Rank Electric Canvas ───────────────────────────────────────────────
/** @type {number|null} */
let _rankElectricAnimId = null;
/** @type {Function|null} */
let _rankElectricResizeHandler = null;
/** @type {string|null} */
let _activeRankElectricId = null;

/**
 * Stops the rank electric animation loop and cleans up.
 */
function stopRankElectricCanvas() {
  _activeRankElectricId = null;
  if (_rankElectricAnimId !== null) {
    window.cancelAnimationFrame(_rankElectricAnimId);
    _rankElectricAnimId = null;
  }
  if (_rankElectricResizeHandler !== null) {
    window.removeEventListener('resize', _rankElectricResizeHandler);
    _rankElectricResizeHandler = null;
  }
}

/**
 * Starts the rank electric canvas animation for Unreal badge on Lambo theme.
 *
 * @param {HTMLElement} container
 */
function startRankElectricCanvas(container) {
  stopRankElectricCanvas();
  if (document.hidden) return;

  const canvas = container.querySelector('.o-rank-electric-canvas');
  if (!canvas) return;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const electricId = Math.random().toString(36).substring(2);
  _activeRankElectricId = electricId;

  const badge = canvas.parentElement;

  const updateSize = () => {
    const badgeW = badge.offsetWidth || badge.clientWidth || 80;
    const badgeH = badge.offsetHeight || badge.clientHeight || 20;
    canvas.width = badgeW + 20;
    canvas.height = badgeH + 20;
  };
  updateSize();
  _rankElectricResizeHandler = updateSize;
  window.addEventListener('resize', _rankElectricResizeHandler);

  let arcs = [];
  let nextArcTime = window.performance.now() + 200;

  const frame = (now) => {
    if (!canvas.isConnected || _activeRankElectricId !== electricId) return;

    const W = canvas.width;
    const H = canvas.height;

    ctx.clearRect(0, 0, W, H);

    if (now >= nextArcTime) {
      nextArcTime = now + 400 + Math.random() * 500;
      if (arcs.length < 2) {
        const x1 = 10 + Math.random() * (W - 20);
        const y1 = 10 + Math.random() * (H - 20);
        const angle = Math.random() * Math.PI * 2;
        const dist = 12 + Math.random() * 18;
        const x2 = Math.max(5, Math.min(W - 5, x1 + Math.cos(angle) * dist));
        const y2 = Math.max(5, Math.min(H - 5, y1 + Math.sin(angle) * dist));
        arcs.push({
          points: generateLightningPoints(x1, y1, x2, y2, 6, 3),
          life: 14,
          maxLife: 14
        });
      }
    }

    arcs = arcs.filter(arc => {
      if (arc.life <= 0) return false;
      const alpha = (arc.life / arc.maxLife) * (0.6 + Math.random() * 0.4);

      ctx.beginPath();
      ctx.strokeStyle = `rgba(74, 222, 128, ${alpha * 0.4})`;
      ctx.lineWidth = 2.0;
      drawPoints(ctx, arc.points);
      ctx.stroke();

      ctx.beginPath();
      ctx.strokeStyle = `rgba(217, 249, 157, ${alpha})`;
      ctx.lineWidth = 0.9;
      drawPoints(ctx, arc.points);
      ctx.stroke();

      arc.life--;
      return true;
    });

    _rankElectricAnimId = window.requestAnimationFrame(frame);
  };

  _rankElectricAnimId = window.requestAnimationFrame(frame);
}

// ─── Lambo Lightning Canvas (Thunder Surge Engine) ───────────────────────────
/** @type {number|null} */
let _lightningAnimId = null;
/** @type {Function|null} */
let _lightningResizeHandler = null;
/** @type {string|null} */
let _activeLightningId = null;
/** @type {number|null} */
let _lastMainBoltBorder = null;
/** @type {number|null} */
let _impactShakeTimeout = null;

/**
 * Helper to render an array of points {x, y} to a canvas context path.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Array<{ x: number, y: number }>} points
 */
function drawPoints(ctx, points) {
  if (!points || points.length === 0) return;
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) {
    ctx.lineTo(points[i].x, points[i].y);
  }
}

/**
 * Procedural recursive midpoint displacement for lightning paths.
 *
 * @param {number} x1
 * @param {number} y1
 * @param {number} x2
 * @param {number} y2
 * @param {number} roughness
 * @param {number} depth
 * @returns {Array<{ x: number, y: number }>}
 */
function generateLightningPoints(x1, y1, x2, y2, roughness, depth) {
  let points = [{ x: x1, y: y1 }, { x: x2, y: y2 }];
  let r = roughness;
  for (let i = 0; i < depth; i++) {
    const newPoints = [points[0]];
    for (let j = 0; j < points.length - 1; j++) {
      const p1 = points[j];
      const p2 = points[j + 1];
      const mx = (p1.x + p2.x) / 2;
      const my = (p1.y + p2.y) / 2;
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const len = Math.hypot(dx, dy);
      if (len > 0.001) {
        const nx = -dy / len;
        const ny = dx / len;
        const disp = (Math.random() - 0.5) * 2 * r;
        newPoints.push({ x: mx + nx * disp, y: my + ny * disp });
      }
      newPoints.push(p2);
    }
    points = newPoints;
    r *= 0.55;
  }
  return points;
}

/**
 * Stops the lightning animation loop and cleans up.
 */
function stopLightningCanvas() {
  _activeLightningId = null;
  if (_lightningAnimId !== null) {
    window.cancelAnimationFrame(_lightningAnimId);
    _lightningAnimId = null;
  }
  if (_lightningResizeHandler !== null) {
    window.removeEventListener('resize', _lightningResizeHandler);
    _lightningResizeHandler = null;
  }
  if (_impactShakeTimeout !== null) {
    clearTimeout(_impactShakeTimeout);
    _impactShakeTimeout = null;
  }
}

/**
 * Starts the lightning canvas animation loop inside the container.
 * Renders ambient multi-directional lightning bolts, periodic main bolts converging to rank,
 * impact sparks and background discharge flashes.
 *
 * @param {HTMLElement} container - The active overlay container
 */
function startLightningCanvas(container) {
  stopLightningCanvas();
  if (document.hidden) return;

  const canvas = container.querySelector('.lightning-canvas');
  if (!canvas) return;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const lightningId = Math.random().toString(36).substring(2);
  _activeLightningId = lightningId;

  const updateSize = () => {
    canvas.width = container.clientWidth;
    canvas.height = container.clientHeight;
  };
  updateSize();
  _lightningResizeHandler = updateSize;
  window.addEventListener('resize', _lightningResizeHandler);

  let bolts = [];
  let sparks = [];
  let flashAlpha = 0;
  let nextAmbientTime = window.performance.now() + 500;
  let nextMainBoltTime = window.performance.now() + 6000 + Math.random() * 4000;
  let dividerPoints = null;
  let nextDividerTime = 0;

  const frame = (now) => {
    if (!canvas.isConnected || _activeLightningId !== lightningId) return;

    const W = canvas.width;
    const H = canvas.height;

    ctx.clearRect(0, 0, W, H);

    // 1. Background Discharge Flash
    if (flashAlpha > 0.002) {
      ctx.fillStyle = `rgba(134, 239, 172, ${flashAlpha})`;
      if (typeof ctx.fillRect === 'function') {
        ctx.fillRect(0, 0, W, H);
      }
      flashAlpha -= 0.025;
    }

    // 1b. Divider lightning arc (contained strictly within the divider bounds, re-forms every ~200ms)
    if (now >= nextDividerTime) {
      nextDividerTime = now + 180 + Math.random() * 120;
      dividerPoints = null;
      const divider = container.querySelector('.o-divider, .o-divider-h');
      if (divider) {
        const dRect = divider.getBoundingClientRect();
        const cRect = canvas.getBoundingClientRect();
        if (dRect.width > 0 || dRect.height > 0) {
          const left = dRect.left - cRect.left;
          const top = dRect.top - cRect.top;
          const isVerticalDivider = dRect.height > dRect.width;
          dividerPoints = isVerticalDivider
            ? generateLightningPoints(left + dRect.width / 2, top, left + dRect.width / 2, top + dRect.height, 1.6, 3)
            : generateLightningPoints(left, top + dRect.height / 2, left + dRect.width, top + dRect.height / 2, 1.6, 3);
        }
      }
    }
    if (dividerPoints) {
      const dFlicker = 0.55 + Math.random() * 0.45;
      ctx.beginPath();
      ctx.strokeStyle = `rgba(74, 222, 128, ${dFlicker * 0.35})`;
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      drawPoints(ctx, dividerPoints);
      ctx.stroke();

      ctx.beginPath();
      ctx.strokeStyle = `rgba(217, 249, 157, ${dFlicker})`;
      ctx.lineWidth = 0.7;
      drawPoints(ctx, dividerPoints);
      ctx.stroke();
    }

    // 2. Ambient Lightning Bolts (Streaking inwards from 4 borders)
    if (now >= nextAmbientTime) {
      nextAmbientTime = now + 550 + Math.random() * 600;
      const spawnCount = Math.random() < 0.3 ? 2 : 1;
      for (let s = 0; s < spawnCount; s++) {
        if (bolts.filter(b => !b.isMain).length >= 6) break;

        const border = Math.floor(Math.random() * 4); // 0=top, 1=right, 2=bottom, 3=left
        let sx = 0;
        let sy = 0;
        let tx = 0;
        let ty = 0;

        if (border === 0) {
          // From top border downwards across the container
          sx = Math.random() * W;
          sy = 0;
          tx = Math.max(5, Math.min(W - 5, sx + (Math.random() - 0.5) * 200));
          ty = H * 0.55 + Math.random() * (H * 0.45);
        } else if (border === 1) {
          // From right border streaking inwards across
          sx = W;
          sy = Math.random() * H;
          tx = Math.max(10, W - (60 + Math.random() * (W * 0.70)));
          ty = Math.max(5, Math.min(H - 5, sy + (Math.random() - 0.5) * 80));
        } else if (border === 2) {
          // From bottom border upwards across
          sx = Math.random() * W;
          sy = H;
          tx = Math.max(5, Math.min(W - 5, sx + (Math.random() - 0.5) * 200));
          ty = Math.random() * (H * 0.45);
        } else {
          // From left border streaking inwards across
          sx = 0;
          sy = Math.random() * H;
          tx = Math.min(W - 10, 60 + Math.random() * (W * 0.70));
          ty = Math.max(5, Math.min(H - 5, sy + (Math.random() - 0.5) * 80));
        }

        const boltPoints = generateLightningPoints(sx, sy, tx, ty, 20, 4);
        const branches = [];

        // Add 1-2 forks on ambient bolts for realistic storm lightning
        if (boltPoints.length > 6 && Math.random() < 0.65) {
          const splitIdx = Math.floor(boltPoints.length * (0.35 + Math.random() * 0.35));
          const sp = boltPoints[splitIdx];
          const bAngle = Math.atan2(ty - sy, tx - sx) + (Math.random() > 0.5 ? 0.6 : -0.6);
          const bDist = 22 + Math.random() * 38;
          const bx = Math.max(5, Math.min(W - 5, sp.x + Math.cos(bAngle) * bDist));
          const by = Math.max(5, Math.min(H - 5, sp.y + Math.sin(bAngle) * bDist));
          branches.push(generateLightningPoints(sp.x, sp.y, bx, by, 12, 3));
        }

        bolts.push({
          points: boltPoints,
          branches: branches.length > 0 ? branches : null,
          width: 0.9,
          life: 55 + Math.floor(Math.random() * 25),
          maxLife: 80,
          isMain: false
        });
      }
    }

    // 3. Main Bolt (Converges into .o-rank-badge as the lightning rod)
    if (now >= nextMainBoltTime) {
      nextMainBoltTime = now + 4500 + Math.random() * 4000;

      // Pick a border different from the last main bolt
      let border = Math.floor(Math.random() * 4);
      if (border === _lastMainBoltBorder) {
        border = (border + 1 + Math.floor(Math.random() * 3)) % 4;
      }
      _lastMainBoltBorder = border;

      let sx = 0;
      let sy = 0;
      if (border === 0) { sx = Math.random() * W; sy = 0; }
      else if (border === 1) { sx = W; sy = Math.random() * H; }
      else if (border === 2) { sx = Math.random() * W; sy = H; }
      else { sx = 0; sy = Math.random() * H; }

      // Target rank badge center
      const badge = container.querySelector('.o-rank-badge');
      let tx = W * 0.25;
      let ty = H * 0.5;
      if (badge) {
        const bRect = badge.getBoundingClientRect();
        const cRect = canvas.getBoundingClientRect();
        if (bRect.width > 0 && bRect.height > 0) {
          tx = (bRect.left - cRect.left) + bRect.width / 2;
          ty = (bRect.top - cRect.top) + bRect.height / 2;
        }
      }

      const mainPoints = generateLightningPoints(sx, sy, tx, ty, 28, 5);
      const branches = [];

      // Generate 2-3 branch splits
      if (mainPoints.length > 8) {
        const splitIdx1 = Math.floor(mainPoints.length * 0.35);
        const p1 = mainPoints[splitIdx1];
        const b1End = {
          x: Math.max(5, Math.min(W - 5, p1.x + (Math.random() - 0.5) * 75)),
          y: Math.max(5, Math.min(H - 5, p1.y + (Math.random() - 0.5) * 60))
        };
        branches.push(generateLightningPoints(p1.x, p1.y, b1End.x, b1End.y, 14, 3));

        const splitIdx2 = Math.floor(mainPoints.length * 0.65);
        const p2 = mainPoints[splitIdx2];
        const b2End = {
          x: Math.max(5, Math.min(W - 5, p2.x + (Math.random() - 0.5) * 70)),
          y: Math.max(5, Math.min(H - 5, p2.y + (Math.random() - 0.5) * 55))
        };
        branches.push(generateLightningPoints(p2.x, p2.y, b2End.x, b2End.y, 14, 3));
      }

      bolts.push({
        points: mainPoints,
        branches,
        width: 1.7,
        life: 16,
        maxLife: 16,
        isMain: true
      });

      // Impact effects
      flashAlpha = 0.12;
      container.classList.add('lightning-impact');
      if (_impactShakeTimeout !== null) clearTimeout(_impactShakeTimeout);
      _impactShakeTimeout = setTimeout(() => {
        container.classList.remove('lightning-impact');
        _impactShakeTimeout = null;
      }, 200);

      // Impact sparks
      const sparkCount = 18 + Math.floor(Math.random() * 10);
      for (let s = 0; s < sparkCount; s++) {
        const speed = 2.0 + Math.random() * 4.0;
        const sAngle = Math.random() * Math.PI * 2;
        sparks.push({
          x: tx,
          y: ty,
          vx: Math.cos(sAngle) * speed,
          vy: Math.sin(sAngle) * speed,
          life: 9 + Math.floor(Math.random() * 7),
          maxLife: 16,
          size: 1.0 + Math.random() * 1.4
        });
      }
    }

    // 4. Draw & update bolts
    bolts = bolts.filter(bolt => {
      if (bolt.life <= 0) return false;
      const progress = bolt.life / bolt.maxLife;
      const flicker = 0.85 + Math.sin(bolt.life * 0.3) * 0.15;
      const alpha = progress * flicker;

      // Glow stroke
      ctx.beginPath();
      ctx.strokeStyle = `rgba(74, 222, 128, ${alpha * 0.60})`;
      ctx.lineWidth = bolt.width * 2.2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      drawPoints(ctx, bolt.points);
      if (bolt.branches) {
        bolt.branches.forEach(b => drawPoints(ctx, b));
      }
      ctx.stroke();

      // Core bright stroke
      ctx.beginPath();
      ctx.strokeStyle = `rgba(217, 249, 157, ${alpha})`;
      ctx.lineWidth = bolt.width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      drawPoints(ctx, bolt.points);
      if (bolt.branches) {
        bolt.branches.forEach(b => drawPoints(ctx, b));
      }
      ctx.stroke();

      bolt.life--;
      return true;
    });

    // 5. Draw & update sparks
    sparks = sparks.filter(spark => {
      if (spark.life <= 0) return false;
      spark.x += spark.vx;
      spark.y += spark.vy;
      spark.vy += 0.12;
      spark.vx *= 0.94;

      const sparkAlpha = spark.life / spark.maxLife;
      ctx.fillStyle = `rgba(134, 239, 172, ${sparkAlpha})`;
      ctx.beginPath();
      ctx.arc(spark.x, spark.y, spark.size, 0, Math.PI * 2);
      ctx.fill();

      spark.life--;
      return true;
    });

    _lightningAnimId = window.requestAnimationFrame(frame);
  };

  _lightningAnimId = window.requestAnimationFrame(frame);
}

// ─── Seasonal Christmas Canvas Engines ───────────────────────────────────────

/**
 * Creates a reusable DPI-aware animation controller for seasonal canvases.
 *
 * @param {object} config
 * @returns {{ start: Function, stop: Function }}
 */
function createSeasonalCanvasController({ canvasSelector, verticalClass, defaultDims, useParentBox, createState, drawFrame, onStop }) {
  let animId = null;
  let resizeHandler = null;
  let activeContainer = null;

  function stop() {
    if (animId !== null) {
      window.cancelAnimationFrame(animId);
      animId = null;
    }
    if (resizeHandler !== null) {
      window.removeEventListener('resize', resizeHandler);
      resizeHandler = null;
    }
    if (onStop && activeContainer) {
      onStop(activeContainer);
    }
    activeContainer = null;
  }

  function start(container) {
    stop();
    if (!container || document.hidden) return;

    const canvas = container.querySelector(canvasSelector);
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    activeContainer = container;
    const isVertical = verticalClass ? container.classList.contains(verticalClass) : false;
    let width = isVertical ? defaultDims.vw : defaultDims.hw;
    let height = isVertical ? defaultDims.vh : defaultDims.hh;
    let activeDpr = Math.min(window.devicePixelRatio || 1, 2);

    const syncSize = () => {
      const boxEl = useParentBox ? (canvas.parentElement || container) : container;
      activeDpr = Math.min(window.devicePixelRatio || 1, 2);
      width = boxEl.clientWidth || (isVertical ? defaultDims.vw : defaultDims.hw);
      height = boxEl.clientHeight || (isVertical ? defaultDims.vh : defaultDims.hh);
      canvas.width = Math.round(width * activeDpr);
      canvas.height = Math.round(height * activeDpr);
      ctx.setTransform(activeDpr, 0, 0, activeDpr, 0, 0);
    };

    syncSize();
    resizeHandler = syncSize;
    window.addEventListener('resize', resizeHandler);

    const state = createState(width, height, isVertical);
    let lastNow = window.performance.now();
    let simTime = 0;

    const frame = now => {
      if (document.hidden) {
        animId = null;
        return;
      }
      const dt = Math.min(0.08, Math.max(0, (now - lastNow) / 1000));
      lastNow = now;
      simTime += dt;
      // Clear full backing pixel buffer to prevent subpixel residue on odd heights
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(activeDpr, 0, 0, activeDpr, 0, 0);
      drawFrame({ ctx, W: width, H: height, isVertical, dt, simTime, state, container });
      animId = window.requestAnimationFrame(frame);
    };

    animId = window.requestAnimationFrame(frame);
  }

  return { start, stop };
}

// ─── Vongola Guardian Canvas Engines (Ryohei, Mukuro, Hibari) ────────────────

function guardianClamp01(v) {
  return v < 0 ? 0 : (v > 1 ? 1 : v);
}

function guardianSmoothstep(e0, e1, x) {
  const t = guardianClamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

function guardianLerp(a, b, t) {
  return a + (b - a) * t;
}

function isReducedMotionPreferred() {
  return typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const GUARDIAN_NOISE_PERM = (() => {
  const base = new Uint8Array(256);
  for (let i = 0; i < 256; i++) base[i] = i;
  let seed = 13379;
  for (let i = 255; i > 0; i--) {
    seed = (seed * 16807) % 2147483647;
    const j = seed % (i + 1);
    const tmp = base[i];
    base[i] = base[j];
    base[j] = tmp;
  }
  const perm = new Uint8Array(512);
  for (let i = 0; i < 512; i++) perm[i] = base[i & 255];
  return perm;
})();

function guardianHash2(ix, iy) {
  return GUARDIAN_NOISE_PERM[(GUARDIAN_NOISE_PERM[ix & 255] + (iy & 255)) & 255] / 255;
}

function guardianValNoise2D(x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = guardianHash2(ix, iy);
  const b = guardianHash2(ix + 1, iy);
  const c = guardianHash2(ix, iy + 1);
  const d = guardianHash2(ix + 1, iy + 1);
  return guardianLerp(guardianLerp(a, b, u), guardianLerp(c, d, u), v);
}

function guardianFbm2D(x, y, octaves) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * guardianValNoise2D(x * freq, y * freq);
    norm += amp;
    amp *= 0.5;
    freq *= 2.02;
  }
  return sum / norm;
}

function getElementCenterInContainer(container, target, fallbackX, fallbackY) {
  if (
    target &&
    typeof container.getBoundingClientRect === 'function' &&
    typeof target.getBoundingClientRect === 'function'
  ) {
    const cRect = container.getBoundingClientRect();
    const tRect = target.getBoundingClientRect();
    if (tRect.width > 0 && tRect.height > 0 && cRect.width > 0) {
      return {
        x: (tRect.left + tRect.width / 2) - cRect.left,
        y: (tRect.top + tRect.height / 2) - cRect.top
      };
    }
  }
  return { x: fallbackX, y: fallbackY };
}

const RYOHEI_BEAT_PERIOD = 1.8;

const ryoheiCanvasController = createSeasonalCanvasController({
  canvasSelector: '.ryohei-canvas',
  verticalClass: 'ryohei-v',
  defaultDims: { hw: 330, hh: 70, vw: 164, vh: 100 },
  useParentBox: false,
  onStop(container) {
    const badge = container.querySelector('.o-rank-badge');
    if (badge) badge.classList.remove('sun-beat', 'sun-pulse');
  },
  createState() {
    return {
      elapsed: 0,
      beatTimer: 0.9,
      beatCount: 0,
      cannon: { active: false, elapsed: 0, duration: 0.56, cx: 85, cy: 30 },
      particles: Array.from({ length: 40 }, () => ({
        x: Math.random(),
        y: Math.random(),
        r: 0.6 + Math.random() * 1.15,
        vy: 20 + Math.random() * 28,
        alpha: 0.15 + Math.random() * 0.3,
        swayFreq: 2.2 + Math.random() * 2.4,
        swayAmp: 2 + Math.random() * 4.5,
        phase: Math.random() * Math.PI * 2
      }))
    };
  },
  drawFrame({ ctx, W, H, isVertical, dt, state, container }) {
    const animate = !isReducedMotionPreferred();
    if (animate) state.elapsed += dt;
    const tClock = state.elapsed;

    const sunCx = W * 0.5;
    const sunCy = H + (isVertical ? 8 : 5);
    const flareBoost = state.cannon.active
      ? Math.max(0, 1 - (state.cannon.elapsed / state.cannon.duration) * 1.6) * 0.55
      : 0;

    // 1. Soft horizon sunrise dome (lemon-yellow only — no orange/gold)
    ctx.save();
    const domeR = (isVertical ? 78 : 118) * (1 + flareBoost * 0.25);
    const domeGrad = ctx.createRadialGradient(sunCx, sunCy, 4, sunCx, sunCy, domeR);
    domeGrad.addColorStop(0, `rgba(254, 249, 195, ${Math.min(0.42, 0.24 + flareBoost * 0.14).toFixed(4)})`);
    domeGrad.addColorStop(0.45, `rgba(250, 204, 21, ${Math.min(0.22, 0.10 + flareBoost * 0.08).toFixed(4)})`);
    domeGrad.addColorStop(1, 'rgba(250, 204, 21, 0)');
    ctx.fillStyle = domeGrad;
    ctx.beginPath();
    ctx.arc(sunCx, sunCy, domeR, 0, Math.PI * 2);
    ctx.fill();

    // 2. Soft feathered sunbeams fanning symmetrically left & right
    const rayLen = Math.max(W, H) * 0.95;
    const rayCount = 8;
    const angStart = -Math.PI + 0.16;
    const angEnd = -0.16;
    const passes = [
      { spreadMul: 1.9, alphaMul: 0.22 },
      { spreadMul: 1.25, alphaMul: 0.38 },
      { spreadMul: 0.65, alphaMul: 0.45 }
    ];
    for (let i = 0; i < rayCount; i++) {
      const frac = i / (rayCount - 1);
      const ang = angStart + frac * (angEnd - angStart) + Math.sin(tClock * 0.3 + i * 0.7) * 0.04;
      const baseSpread = i % 2 === 0 ? 0.10 : 0.075;
      const peakAlpha = Math.min(0.14, (i % 2 === 0 ? 0.065 : 0.045) + flareBoost * 0.04);

      for (let p = 0; p < passes.length; p++) {
        const sp = baseSpread * passes[p].spreadMul;
        const a = peakAlpha * passes[p].alphaMul;
        const rayGrad = ctx.createLinearGradient(
          sunCx,
          sunCy,
          sunCx + Math.cos(ang) * rayLen,
          sunCy + Math.sin(ang) * rayLen
        );
        rayGrad.addColorStop(0, `rgba(254, 249, 195, ${a.toFixed(4)})`);
        rayGrad.addColorStop(0.38, `rgba(250, 204, 21, ${(a * 0.55).toFixed(4)})`);
        rayGrad.addColorStop(1, 'rgba(250, 204, 21, 0)');
        ctx.fillStyle = rayGrad;
        ctx.beginPath();
        ctx.moveTo(sunCx, sunCy);
        ctx.lineTo(sunCx + Math.cos(ang - sp) * rayLen, sunCy + Math.sin(ang - sp) * rayLen);
        ctx.lineTo(sunCx + Math.cos(ang + sp) * rayLen, sunCy + Math.sin(ang + sp) * rayLen);
        ctx.closePath();
        ctx.fill();
      }
    }

    // 3. Soft sun crown peeking at bottom-center
    const sunPulse = Math.sin((tClock / 3) * Math.PI * 2) * 1.0;
    const sunR = (isVertical ? 15 : 17) + sunPulse + flareBoost * 2.5;
    const orbGrad = ctx.createRadialGradient(sunCx, sunCy, 0.5, sunCx, sunCy, sunR * 1.35);
    orbGrad.addColorStop(0, 'rgba(255, 255, 255, 0.72)');
    orbGrad.addColorStop(0.36, 'rgba(254, 249, 195, 0.56)');
    orbGrad.addColorStop(0.68, 'rgba(250, 204, 21, 0.28)');
    orbGrad.addColorStop(1, 'rgba(250, 204, 21, 0)');
    ctx.fillStyle = orbGrad;
    ctx.beginPath();
    ctx.arc(sunCx, sunCy, sunR * 1.35, 0, Math.PI * 2);
    ctx.fill();

    // 3b. Subtle rotating rays radiating from behind .o-rank-badge
    const rankBadge = container.querySelector('.o-rank-badge');
    const badgeCenter = getElementCenterInContainer(
      container,
      rankBadge,
      isVertical ? W * 0.5 : W * 0.25,
      isVertical ? H * 0.24 : H * 0.38
    );
    const uRayLen = isVertical ? 36 : 44;
    const uRot = tClock * 0.14;
    const uPeak = Math.min(0.08, 0.042 + flareBoost * 0.03);
    const uPasses = [
      { spread: 0.16, mul: 0.4 },
      { spread: 0.09, mul: 0.6 }
    ];
    for (let i = 0; i < 8; i++) {
      const ang = uRot + (i / 8) * Math.PI * 2;
      for (let p = 0; p < uPasses.length; p++) {
        const sp = uPasses[p].spread;
        const a = uPeak * uPasses[p].mul;
        const ug = ctx.createLinearGradient(
          badgeCenter.x,
          badgeCenter.y,
          badgeCenter.x + Math.cos(ang) * uRayLen,
          badgeCenter.y + Math.sin(ang) * uRayLen
        );
        ug.addColorStop(0, `rgba(254, 249, 195, ${a.toFixed(4)})`);
        ug.addColorStop(0.55, `rgba(250, 204, 21, ${(a * 0.45).toFixed(4)})`);
        ug.addColorStop(1, 'rgba(250, 204, 21, 0)');
        ctx.fillStyle = ug;
        ctx.beginPath();
        ctx.moveTo(badgeCenter.x, badgeCenter.y);
        ctx.lineTo(badgeCenter.x + Math.cos(ang - sp) * uRayLen, badgeCenter.y + Math.sin(ang - sp) * uRayLen);
        ctx.lineTo(badgeCenter.x + Math.cos(ang + sp) * uRayLen, badgeCenter.y + Math.sin(ang + sp) * uRayLen);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();

    // 4. Rising heat / vitality particles
    for (let i = 0; i < state.particles.length; i++) {
      const p = state.particles[i];
      if (animate) {
        p.y -= (p.vy * dt) / H;
        if (p.y < -0.08) {
          p.y = 1.06;
          p.x = Math.random();
        }
      }
      const px = p.x * W + Math.sin(tClock * p.swayFreq + p.phase) * p.swayAmp;
      const py = p.y * H;
      const fade = Math.max(0, Math.min(1, p.y * 1.4));
      const alpha = Math.min(0.45, p.alpha * fade);
      ctx.beginPath();
      ctx.arc(px, py, p.r, 0, Math.PI * 2);
      ctx.fillStyle = i % 3 === 0
        ? `rgba(254, 249, 195, ${alpha.toFixed(3)})`
        : `rgba(250, 204, 21, ${alpha.toFixed(3)})`;
      ctx.fill();
    }

    // 5. Unified single-clock heartbeat (1.8s) + Maximum Cannon shockwave every 3rd beat
    if (animate) {
      state.beatTimer += dt;
      if (state.beatTimer >= RYOHEI_BEAT_PERIOD) {
        state.beatTimer -= RYOHEI_BEAT_PERIOD;
        state.beatCount += 1;
        if (state.beatCount % 3 === 0) {
          state.cannon.cx = badgeCenter.x;
          state.cannon.cy = badgeCenter.y;
          state.cannon.active = true;
          state.cannon.elapsed = 0;
          if (rankBadge) {
            rankBadge.classList.remove('sun-beat', 'sun-pulse');
            void rankBadge.offsetWidth;
            rankBadge.classList.add('sun-pulse');
          }
        } else if (rankBadge) {
          rankBadge.classList.remove('sun-beat', 'sun-pulse');
          void rankBadge.offsetWidth;
          rankBadge.classList.add('sun-beat');
        }
      }
      if (state.cannon.active) {
        state.cannon.elapsed += dt;
        if (state.cannon.elapsed >= state.cannon.duration) {
          state.cannon.active = false;
          if (rankBadge) rankBadge.classList.remove('sun-pulse');
        }
      }
    }

    if (state.cannon.active) {
      const t = Math.min(1, state.cannon.elapsed / state.cannon.duration);
      const easeOut = 1 - Math.pow(1 - t, 3);
      const radius = easeOut * 62;
      const ringAlpha = (1 - t) * 0.78;
      const flashAlpha = Math.max(0, (1 - t * 2.1) * 0.08);
      if (flashAlpha > 0.002) {
        ctx.fillStyle = `rgba(254, 249, 195, ${flashAlpha.toFixed(4)})`;
        ctx.fillRect(0, 0, W, H);
      }
      ctx.save();
      ctx.beginPath();
      ctx.arc(state.cannon.cx, state.cannon.cy, radius, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(250, 204, 21, ${ringAlpha.toFixed(3)})`;
      ctx.lineWidth = Math.max(0.8, 3.2 * (1 - t));
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(state.cannon.cx, state.cannon.cy, radius * 0.94, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(254, 249, 195, ${(ringAlpha * 0.85).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.5, 1.3 * (1 - t));
      ctx.stroke();
      ctx.restore();
    }
  }
});

/**
 * Starts the Ryohei Sun Flame background canvas animation.
 *
 * @param {HTMLElement} container
 */
function startRyoheiCanvas(container) {
  ryoheiCanvasController.start(container);
}

/**
 * Stops the Ryohei Sun Flame canvas loop and clears transient pulse classes.
 */
function stopRyoheiCanvas() {
  ryoheiCanvasController.stop();
}

function drawSixPathsEye(ctx, tClock, cx, cy, scale, construct, vis, glitchAmt, isGhost) {
  const halfW = 20 * scale;
  const openH = 10.8 * scale * (0.08 + 0.92 * construct);
  const offsetX = isGhost ? 2.2 * glitchAmt : 0;
  const alpha = vis * 0.34 * (isGhost ? 0.65 * glitchAmt : 1);
  if (alpha <= 0.008) return;

  ctx.save();
  ctx.translate(cx + offsetX, cy);

  ctx.beginPath();
  ctx.moveTo(-halfW, 0);
  ctx.quadraticCurveTo(0, -openH * 1.45, halfW, 0);
  ctx.quadraticCurveTo(0, openH * 1.45, -halfW, 0);
  ctx.closePath();

  if (!isGhost) {
    ctx.fillStyle = `rgba(38, 6, 16, ${(alpha * 0.24).toFixed(4)})`;
    ctx.fill();
  }

  ctx.strokeStyle = isGhost
    ? `rgba(129, 140, 248, ${(alpha * 0.72).toFixed(4)})`
    : `rgba(220, 38, 38, ${(alpha * 0.72).toFixed(4)})`;
  ctx.lineWidth = 1.25;
  if (!isGhost) {
    ctx.shadowColor = 'rgba(220, 38, 38, 0.55)';
    ctx.shadowBlur = 7;
  }
  ctx.stroke();

  ctx.save();
  ctx.clip();

  const irisR = 10 * scale;
  if (!isGhost) {
    const irisGrad = ctx.createRadialGradient(0, 0, 1, 0, 0, irisR * 1.15);
    irisGrad.addColorStop(0, `rgba(220, 38, 38, ${(alpha * 0.34).toFixed(4)})`);
    irisGrad.addColorStop(0.65, `rgba(153, 27, 27, ${(alpha * 0.20).toFixed(4)})`);
    irisGrad.addColorStop(1, 'rgba(67, 56, 202, 0)');
    ctx.fillStyle = irisGrad;
    ctx.beginPath();
    ctx.arc(0, 0, irisR * 1.15, 0, Math.PI * 2);
    ctx.fill();
  }

  const rot = tClock * 0.35;
  ctx.strokeStyle = isGhost
    ? `rgba(129, 140, 248, ${(alpha * 0.65).toFixed(4)})`
    : `rgba(248, 113, 113, ${(alpha * 0.68).toFixed(4)})`;
  ctx.lineWidth = 0.85;
  for (let s = 0; s < 6; s++) {
    const start = rot + s * (Math.PI / 3) + 0.16;
    const end = start + Math.PI / 3 - 0.32;
    ctx.beginPath();
    ctx.arc(0, 0, irisR * 1.24, start, end);
    ctx.stroke();
  }

  ctx.lineWidth = 0.95;
  ctx.beginPath();
  ctx.arc(0, 0, irisR * 0.86, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = isGhost
    ? `rgba(129, 140, 248, ${(alpha * 0.78).toFixed(4)})`
    : `rgba(254, 202, 202, ${(alpha * 0.80).toFixed(4)})`;
  if (!isGhost) {
    ctx.shadowColor = 'rgba(220, 38, 38, 0.72)';
    ctx.shadowBlur = 5;
  }
  ctx.font = `800 ${Math.round(13 * scale)}px "Outfit", serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('六', 0, 0.8);

  ctx.restore();
  ctx.restore();
}

function drawMukuroSilhouette(ctx, x, baseY, sc, alpha) {
  ctx.save();
  ctx.translate(x, baseY);
  ctx.scale(sc, sc);

  const grad = ctx.createLinearGradient(0, -44, 0, 0);
  grad.addColorStop(0, `rgba(196, 181, 253, ${(alpha * 1.05).toFixed(4)})`);
  grad.addColorStop(0.55, `rgba(129, 140, 248, ${(alpha * 0.82).toFixed(4)})`);
  grad.addColorStop(1, 'rgba(67, 56, 202, 0)');
  ctx.fillStyle = grad;
  ctx.shadowColor = `rgba(165, 180, 252, ${(alpha * 0.75).toFixed(4)})`;
  ctx.shadowBlur = 5;

  ctx.beginPath();
  ctx.moveTo(-17, 0);
  ctx.quadraticCurveTo(-15, -13, -7, -15);
  ctx.lineTo(-5.5, -20);
  ctx.lineTo(-2.5, -17);
  ctx.lineTo(2.5, -17);
  ctx.lineTo(5.5, -20);
  ctx.lineTo(7, -15);
  ctx.quadraticCurveTo(15, -13, 17, 0);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(-4, -18);
  ctx.lineTo(-7.5, -23);
  ctx.quadraticCurveTo(-10, -29, -8.5, -34);
  ctx.lineTo(-12.5, -36);
  ctx.quadraticCurveTo(-8.5, -37.5, -6.5, -39.5);
  ctx.lineTo(-9, -45);
  ctx.lineTo(-3, -40.5);
  ctx.lineTo(1.5, -47);
  ctx.lineTo(3.5, -40.5);
  ctx.lineTo(9.5, -44);
  ctx.lineTo(6.5, -37);
  ctx.lineTo(11, -33.5);
  ctx.quadraticCurveTo(9, -27, 6.5, -22);
  ctx.lineTo(4, -18);
  ctx.closePath();
  ctx.fill();

  ctx.shadowColor = `rgba(220, 38, 38, ${(alpha * 1.4).toFixed(4)})`;
  ctx.shadowBlur = 4;
  ctx.fillStyle = `rgba(220, 38, 38, ${Math.min(0.45, alpha * 1.4).toFixed(4)})`;
  ctx.beginPath();
  ctx.arc(-2.6, -29.5, 1.35, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawChromeSilhouette(ctx, x, baseY, sc, alpha) {
  ctx.save();
  ctx.translate(x, baseY);
  ctx.scale(sc, sc);

  const grad = ctx.createLinearGradient(0, -40, 0, 0);
  grad.addColorStop(0, `rgba(196, 181, 253, ${(alpha * 1.05).toFixed(4)})`);
  grad.addColorStop(0.55, `rgba(129, 140, 248, ${(alpha * 0.80).toFixed(4)})`);
  grad.addColorStop(1, 'rgba(67, 56, 202, 0)');
  ctx.fillStyle = grad;
  ctx.shadowColor = `rgba(165, 180, 252, ${(alpha * 0.72).toFixed(4)})`;
  ctx.shadowBlur = 5;

  ctx.beginPath();
  ctx.moveTo(-14.5, 0);
  ctx.quadraticCurveTo(-13, -12, -5.5, -14.5);
  ctx.lineTo(-3.5, -18);
  ctx.lineTo(3.5, -18);
  ctx.lineTo(5.5, -14.5);
  ctx.quadraticCurveTo(13, -12, 14.5, 0);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(-4, -17);
  ctx.lineTo(-9.5, -18.5);
  ctx.quadraticCurveTo(-11.5, -24, -10.5, -30);
  ctx.lineTo(-12.5, -32.5);
  ctx.quadraticCurveTo(-9, -35.5, -6, -37.5);
  ctx.lineTo(-7.5, -42.5);
  ctx.lineTo(-2, -38.5);
  ctx.lineTo(1.5, -43.5);
  ctx.lineTo(3.5, -38);
  ctx.lineTo(8, -40);
  ctx.quadraticCurveTo(11, -34, 10.5, -27);
  ctx.lineTo(11, -18.5);
  ctx.lineTo(4, -17);
  ctx.closePath();
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.strokeStyle = `rgba(15, 10, 34, ${Math.min(0.65, alpha * 1.4).toFixed(4)})`;
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(-7.5, -32);
  ctx.lineTo(6.5, -23.5);
  ctx.stroke();
  ctx.fillStyle = `rgba(15, 10, 34, ${Math.min(0.7, alpha * 1.55).toFixed(4)})`;
  ctx.beginPath();
  ctx.ellipse(-2.4, -28.4, 2.2, 1.55, 0.35, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

const mukuroCanvasController = createSeasonalCanvasController({
  canvasSelector: '.mukuro-canvas',
  verticalClass: 'mukuro-v',
  defaultDims: { hw: 330, hh: 70, vw: 164, vh: 100 },
  useParentBox: false,
  onStop(container) {
    container.classList.remove('illusion');
  },
  createState() {
    const offscreen = document.createElement('canvas');
    const offCtx = typeof offscreen.getContext === 'function' ? offscreen.getContext('2d') : null;
    return {
      elapsed: 0,
      offscreen,
      offCtx,
      imgData: null,
      illusion: { active: false, elapsed: 0, duration: 6.8, nextTimer: 1.6 },
      petals: Array.from({ length: 9 }, (_, i) => ({
        x: Math.random(),
        y: Math.random(),
        size: 2.9 + (i % 3) * 0.9,
        vy: 6.5 + Math.random() * 7.5,
        vx: 4 + Math.random() * 5,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() > 0.5 ? 1 : -1) * (0.4 + Math.random() * 0.6),
        alpha: 0.24 + Math.random() * 0.16,
        phase: Math.random() * Math.PI * 2
      }))
    };
  },
  drawFrame({ ctx, W, H, isVertical, dt, state, container }) {
    const animate = !isReducedMotionPreferred();
    if (animate) state.elapsed += dt;
    const tClock = state.elapsed;

    // 6.8s cycle: Stage 1 (0-2.45s) Subtle Eye -> Stage 2 (2.15-6.8s) Mukuro & Chrome split
    if (animate) {
      if (state.illusion.active) {
        state.illusion.elapsed += dt;
        const t = state.illusion.elapsed;
        if (t >= 0.55 && t <= 0.95) {
          container.classList.add('illusion');
        } else {
          container.classList.remove('illusion');
        }
        if (t >= state.illusion.duration) {
          state.illusion.active = false;
          container.classList.remove('illusion');
        }
      } else {
        state.illusion.nextTimer -= dt;
        if (state.illusion.nextTimer <= 0) {
          state.illusion.active = true;
          state.illusion.elapsed = 0;
          state.illusion.nextTimer = 10 + Math.random() * 4;
          container.classList.remove('illusion');
        }
      }
    }

    let eyeConstruct = 0;
    let eyeVis = 0;
    let glitchAmt = 0;
    let silAlpha = 0;
    if (state.illusion.active) {
      const t = state.illusion.elapsed;
      if (t <= 2.45) {
        eyeConstruct = guardianSmoothstep(0.0, 0.75, t);
        const eyeDissolve = 1 - guardianSmoothstep(1.65, 2.45, t);
        eyeVis = eyeConstruct * eyeDissolve;
        if (t >= 0.55 && t <= 0.95) {
          glitchAmt = Math.sin(((t - 0.55) / 0.40) * Math.PI);
        }
      }
      if (t >= 2.15 && t <= 6.8) {
        const silIn = guardianSmoothstep(2.15, 3.35, t);
        const silOutRaw = 1 - guardianSmoothstep(4.95, 6.80, t);
        silAlpha = silIn * silOutRaw * silOutRaw * 0.24;
      }
    }

    // 1. Procedural organic fBm creeping mist (guarded for headless/mocked canvas)
    if (state.offCtx && typeof state.offCtx.createImageData === 'function') {
      const mw = isVertical ? 56 : 88;
      const mh = isVertical ? 36 : 24;
      if (state.offscreen.width !== mw || state.offscreen.height !== mh || !state.imgData) {
        state.offscreen.width = mw;
        state.offscreen.height = mh;
        state.imgData = state.offCtx.createImageData(mw, mh);
      }
      if (state.imgData && state.imgData.data) {
        const data = state.imgData.data;
        const drift1 = tClock * 0.12;
        const drift2 = tClock * 0.09;
        const driftY = tClock * 0.04;
        const eyeBoost = eyeVis * 0.16;

        for (let py = 0; py < mh; py++) {
          const v = py / (mh - 1);
          const vertBias = 0.42 + 0.58 * Math.pow(v, 0.75);
          for (let px = 0; px < mw; px++) {
            const u = px / (mw - 1);
            const n1 = guardianFbm2D(u * 2.6 - drift1, v * 3.4 + 0.3, 3);
            const n2 = guardianFbm2D(u * 4.4 + drift2 + 7.1, v * 4.8 - driftY, 2);
            const m = n1 * 0.62 + n2 * 0.38;
            const shaped = guardianSmoothstep(0.34, 0.82, m);
            const alphaF = Math.min(0.42, shaped * vertBias * 0.44);

            const cT = guardianClamp01(shaped * 1.15);
            let r = guardianLerp(67, 178, cT);
            let g = guardianLerp(56, 188, cT);
            let b = guardianLerp(202, 255, cT);

            if (eyeBoost > 0.01) {
              const dx = (u - 0.5) * 1.45;
              const dy = (v - 0.5) * 1.2;
              const centerMask = Math.max(0, 1 - (dx * dx + dy * dy) * 3.1) * eyeBoost;
              r = guardianLerp(r, 220, centerMask);
              g = guardianLerp(g, 38, centerMask);
              b = guardianLerp(b, 56, centerMask);
            }

            const idx = (py * mw + px) * 4;
            data[idx] = r;
            data[idx + 1] = g;
            data[idx + 2] = b;
            data[idx + 3] = Math.round(alphaF * 255);
          }
        }
        state.offCtx.putImageData(state.imgData, 0, 0);
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(state.offscreen, 0, 0, W, H);
        ctx.restore();
      }
    }

    const dividerEl = container.querySelector(isVertical ? '.o-divider-h' : '.o-divider');
    const divCenter = getElementCenterInContainer(container, dividerEl, W * 0.5, H * 0.5);

    // 2. Stage 1 — Subtle Six Paths Eye centered on the divider
    if (state.illusion.active && eyeVis > 0.01) {
      const eyeScale = isVertical ? 0.74 : 0.78;
      if (glitchAmt > 0.05) {
        drawSixPathsEye(ctx, tClock, divCenter.x, divCenter.y, eyeScale, eyeConstruct, eyeVis, glitchAmt, true);
        ctx.save();
        const ma = Math.min(0.14, glitchAmt * 0.12);
        ctx.fillStyle = `rgba(220, 38, 38, ${ma.toFixed(4)})`;
        ctx.fillRect(0, H * 0.34 + Math.sin(tClock * 26) * 2, W, 1);
        ctx.fillStyle = `rgba(129, 140, 248, ${(ma * 0.9).toFixed(4)})`;
        ctx.fillRect(0, H * 0.68 - Math.sin(tClock * 22) * 2, W, 1);
        ctx.restore();
      }
      drawSixPathsEye(ctx, tClock, divCenter.x, divCenter.y, eyeScale, eyeConstruct, eyeVis, glitchAmt, false);
    }

    // 3. Stage 2 — Ethereal mist silhouettes splitting 1 -> 2 (Mukuro & Chrome)
    if (state.illusion.active && silAlpha > 0.008) {
      const t = state.illusion.elapsed;
      const sRaw = guardianSmoothstep(2.25, 4.10, t);
      const splitProg = sRaw * sRaw * (3 - 2 * sRaw);
      const rejoin = guardianSmoothstep(5.1, 6.8, t) * 0.18;
      const lift = guardianSmoothstep(4.95, 6.80, t) * 4;
      const centerX = isVertical ? W * 0.5 : divCenter.x;
      const maxOffset = isVertical ? 24 : 28;
      const offset = maxOffset * splitProg * (1 - rejoin);
      const baseY = H - 1 - lift;

      if (splitProg < 0.35) {
        const burstT = 1 - splitProg / 0.35;
        const ba = Math.min(0.32, silAlpha * 1.15 * burstT);
        ctx.save();
        const burst = ctx.createRadialGradient(centerX, H - 22 - lift * 0.5, 1, centerX, H - 22 - lift * 0.5, 26);
        burst.addColorStop(0, `rgba(196, 181, 253, ${ba.toFixed(4)})`);
        burst.addColorStop(0.55, `rgba(129, 140, 248, ${(ba * 0.5).toFixed(4)})`);
        burst.addColorStop(1, 'rgba(67, 56, 202, 0)');
        ctx.fillStyle = burst;
        ctx.beginPath();
        ctx.arc(centerX, H - 22 - lift * 0.5, 26, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      if (isVertical) {
        drawMukuroSilhouette(ctx, centerX - offset, baseY, 0.82, silAlpha);
        drawChromeSilhouette(ctx, centerX + offset, baseY, 0.78, silAlpha);
      } else {
        drawMukuroSilhouette(ctx, centerX - offset, baseY, 0.90, silAlpha);
        drawChromeSilhouette(ctx, centerX + offset, baseY, 0.86, silAlpha);
      }
    }

    // 4. Slow falling pale-violet lotus petals
    for (let i = 0; i < state.petals.length; i++) {
      const p = state.petals[i];
      if (animate) {
        p.y += (p.vy * dt) / H;
        p.x += ((p.vx + Math.sin(tClock * 0.9 + p.phase) * 3) * dt) / W;
        p.rot += p.vrot * dt;
        if (p.y > 1.12 || p.x > 1.12) {
          p.y = -0.1;
          p.x = Math.random() * 0.92;
        }
      }
      ctx.save();
      ctx.translate(p.x * W, p.y * H);
      ctx.rotate(p.rot);
      ctx.fillStyle = `rgba(196, 181, 253, ${p.alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(0, -p.size);
      ctx.quadraticCurveTo(p.size * 0.72, -p.size * 0.1, 0, p.size);
      ctx.quadraticCurveTo(-p.size * 0.72, -p.size * 0.1, 0, -p.size);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }
});

/**
 * Starts the Mukuro Mist Flame background canvas animation.
 *
 * @param {HTMLElement} container
 */
function startMukuroCanvas(container) {
  mukuroCanvasController.start(container);
}

/**
 * Stops the Mukuro Mist Flame canvas loop and clears any active illusion class.
 */
function stopMukuroCanvas() {
  mukuroCanvasController.stop();
}

const HIBARI_CLOUDS_H = [
  { x: 0.14, y: 0.28, sx: 0.72, sy: 0.68, t0: 0.00, t1: 0.52, s0: 0.52, s1: 1.12, drift: 7, baseAlpha: 0.34, phase: 0.2, flip: false, variant: 0 },
  { x: 0.86, y: 0.76, sx: 0.76, sy: 0.70, t0: 0.00, t1: 0.52, s0: 0.52, s1: 1.15, drift: -8, baseAlpha: 0.36, phase: 1.9, flip: true, variant: 1 },
  { x: 0.80, y: 0.24, sx: 0.74, sy: 0.68, t0: 0.08, t1: 0.66, s0: 0.34, s1: 1.10, drift: -7, baseAlpha: 0.38, phase: 3.1, flip: true, variant: 0 },
  { x: 0.20, y: 0.78, sx: 0.78, sy: 0.70, t0: 0.16, t1: 0.72, s0: 0.34, s1: 1.14, drift: 9, baseAlpha: 0.40, phase: 4.2, flip: false, variant: 1 },
  { x: 0.50, y: 0.20, sx: 0.68, sy: 0.62, t0: 0.26, t1: 0.82, s0: 0.30, s1: 1.06, drift: 6, baseAlpha: 0.32, phase: 1.1, flip: false, variant: 1 },
  { x: 0.54, y: 0.82, sx: 0.72, sy: 0.64, t0: 0.34, t1: 0.88, s0: 0.30, s1: 1.08, drift: -7, baseAlpha: 0.34, phase: 2.6, flip: true, variant: 0 },
  { x: 0.34, y: 0.50, sx: 0.66, sy: 0.60, t0: 0.44, t1: 0.94, s0: 0.28, s1: 1.02, drift: 5, baseAlpha: 0.30, phase: 5.0, flip: false, variant: 0 },
  { x: 0.68, y: 0.52, sx: 0.68, sy: 0.62, t0: 0.55, t1: 1.00, s0: 0.28, s1: 1.04, drift: -5, baseAlpha: 0.31, phase: 0.7, flip: true, variant: 1 }
];

const HIBARI_CLOUDS_V = [
  { x: 0.24, y: 0.18, sx: 0.68, sy: 0.64, t0: 0.00, t1: 0.52, s0: 0.52, s1: 1.10, drift: 5, baseAlpha: 0.34, phase: 0.4, flip: false, variant: 0 },
  { x: 0.78, y: 0.84, sx: 0.72, sy: 0.66, t0: 0.00, t1: 0.52, s0: 0.52, s1: 1.12, drift: -5, baseAlpha: 0.36, phase: 2.1, flip: true, variant: 1 },
  { x: 0.78, y: 0.28, sx: 0.66, sy: 0.62, t0: 0.12, t1: 0.70, s0: 0.32, s1: 1.06, drift: -5, baseAlpha: 0.38, phase: 3.3, flip: true, variant: 0 },
  { x: 0.22, y: 0.78, sx: 0.70, sy: 0.64, t0: 0.20, t1: 0.78, s0: 0.32, s1: 1.08, drift: 5, baseAlpha: 0.38, phase: 1.3, flip: false, variant: 1 },
  { x: 0.50, y: 0.42, sx: 0.68, sy: 0.62, t0: 0.32, t1: 0.86, s0: 0.30, s1: 1.02, drift: 4, baseAlpha: 0.30, phase: 4.4, flip: false, variant: 1 },
  { x: 0.48, y: 0.62, sx: 0.66, sy: 0.60, t0: 0.42, t1: 0.94, s0: 0.28, s1: 1.02, drift: -4, baseAlpha: 0.31, phase: 5.1, flip: true, variant: 0 },
  { x: 0.52, y: 0.22, sx: 0.60, sy: 0.56, t0: 0.52, t1: 1.00, s0: 0.28, s1: 1.00, drift: 4, baseAlpha: 0.30, phase: 0.9, flip: true, variant: 0 }
];

function buildHibariCloudPath(ctx, variant) {
  ctx.beginPath();
  if (variant === 1) {
    ctx.moveTo(-36, 11);
    ctx.bezierCurveTo(-45, 11, -46, -2, -33, -3);
    ctx.bezierCurveTo(-31, -15, -15, -19, -9, -11);
    ctx.bezierCurveTo(-4, -24, 14, -24, 18, -11);
    ctx.bezierCurveTo(26, -15, 36, -9, 34, -1);
    ctx.bezierCurveTo(45, 0, 44, 11, 33, 11);
    ctx.closePath();
  } else {
    ctx.moveTo(-34, 11);
    ctx.bezierCurveTo(-44, 11, -44, -1, -31, -2);
    ctx.bezierCurveTo(-30, -14, -16, -16, -11, -8);
    ctx.bezierCurveTo(-6, -25, 15, -26, 20, -10);
    ctx.bezierCurveTo(28, -14, 37, -7, 35, 1);
    ctx.bezierCurveTo(44, 2, 43, 11, 32, 11);
    ctx.closePath();
  }
}

function drawHibariVectorCloud(ctx, cx, cy, sx, sy, alpha, flip, variant) {
  if (alpha <= 0.01) return;
  const fx = flip ? -1 : 1;
  const a = Math.min(0.58, alpha * 1.1);

  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(sx * fx, sy);

  buildHibariCloudPath(ctx, variant);
  ctx.shadowColor = `rgba(185, 66, 202, ${(a * 0.65).toFixed(4)})`;
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = -1.5;

  const bodyGrad = ctx.createLinearGradient(0, -24, 0, 12);
  bodyGrad.addColorStop(0.00, `rgba(228, 165, 244, ${a.toFixed(4)})`);
  bodyGrad.addColorStop(0.28, `rgba(185, 66, 202, ${(a * 0.88).toFixed(4)})`);
  bodyGrad.addColorStop(0.68, `rgba(88, 24, 128, ${(a * 0.72).toFixed(4)})`);
  bodyGrad.addColorStop(1.00, `rgba(28, 10, 48, ${(a * 0.25).toFixed(4)})`);
  ctx.fillStyle = bodyGrad;
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.clip();
  const sheen = ctx.createRadialGradient(3, -20, 2, 3, -12, 34);
  sheen.addColorStop(0, `rgba(245, 208, 254, ${(a * 0.42).toFixed(4)})`);
  sheen.addColorStop(0.55, `rgba(216, 151, 226, ${(a * 0.16).toFixed(4)})`);
  sheen.addColorStop(1, 'rgba(185, 66, 202, 0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(-48, -28, 96, 42);

  ctx.restore();
}

function drawPerchedHibird(ctx, tClock, x, y, reducedMotion) {
  const bob = reducedMotion ? 0 : Math.sin(tClock * 3.1) * 0.35;
  const twitch = (!reducedMotion && Math.sin(tClock * 7.2) > 0.94) ? -0.6 : 0;

  ctx.save();
  ctx.translate(x, y + bob);

  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(-1.2, 2.4);
  ctx.lineTo(-1.2, 4.4);
  ctx.moveTo(0.9, 2.4);
  ctx.lineTo(0.9, 4.4);
  ctx.stroke();

  ctx.fillStyle = '#eab308';
  ctx.beginPath();
  ctx.moveTo(2.4, 0.5);
  ctx.lineTo(6.6, 1.9);
  ctx.lineTo(5.6, 2.7);
  ctx.lineTo(1.8, 1.6);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#fde047';
  ctx.shadowColor = 'rgba(253, 224, 71, 0.42)';
  ctx.shadowBlur = 3;
  ctx.beginPath();
  ctx.ellipse(0, 0.2, 3.4, 2.2, -0.38, 0, Math.PI * 2);
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.fillStyle = '#fef08a';
  ctx.beginPath();
  ctx.arc(-2.5, -2.0, 1.85, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-2.4, -3.7);
  ctx.lineTo(-1.3, -5.0);
  ctx.lineTo(-1.5, -3.4);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#f59e0b';
  ctx.beginPath();
  ctx.moveTo(-4.2, -2.2);
  ctx.lineTo(-6.0, -1.7);
  ctx.lineTo(-4.2, -1.2);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#18181b';
  ctx.beginPath();
  ctx.arc(-3.0, -2.2, 0.48, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#fef9c3';
  ctx.beginPath();
  ctx.ellipse(0.6, 0.2 + twitch, 1.95, 0.95, -0.32, 0, Math.PI * 2);
  ctx.fill();

  const notePhase = (tClock % 4.5) / 4.5;
  if (notePhase < 0.48 && !reducedMotion) {
    const nt = notePhase / 0.48;
    const na = Math.sin(nt * Math.PI) * 0.85;
    ctx.fillStyle = `rgba(254, 240, 138, ${na.toFixed(3)})`;
    ctx.font = '700 7px "Outfit", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('♪', -5.4 - Math.sin(nt * 5) * 1.2, -4.6 - nt * 7.5);
  }
  ctx.restore();
}

const hibariCanvasController = createSeasonalCanvasController({
  canvasSelector: '.hibari-canvas',
  verticalClass: 'hibari-v',
  defaultDims: { hw: 330, hh: 70, vw: 164, vh: 100 },
  useParentBox: false,
  createState() {
    return { elapsed: 0 };
  },
  drawFrame({ ctx, W, H, isVertical, dt, state, container }) {
    const reducedMotion = isReducedMotionPreferred();
    if (!reducedMotion) state.elapsed += dt;
    const tClock = state.elapsed;

    // 1. HiDPI unified Bezier clouds in a 13.2s Propagation cycle (with 1.8s peak hold)
    const clouds = isVertical ? HIBARI_CLOUDS_V : HIBARI_CLOUDS_H;
    const cycle = tClock % 13.2;
    let propRaw;
    if (cycle < 5.0) {
      propRaw = guardianSmoothstep(0.0, 5.0, cycle);
    } else if (cycle < 6.8) {
      propRaw = 1.0;
    } else if (cycle < 11.8) {
      propRaw = 1 - guardianSmoothstep(6.8, 11.8, cycle);
    } else {
      propRaw = 0.0;
    }
    const prop = guardianClamp01(propRaw * 0.95);

    for (let i = 0; i < clouds.length; i++) {
      const c = clouds[i];
      const growth = c.t0 === 0
        ? guardianLerp(0.5, 1, guardianSmoothstep(0, c.t1, prop))
        : guardianSmoothstep(c.t0, c.t1, prop);
      if (growth <= 0.02) continue;
      const sc = guardianLerp(c.s0, c.s1, growth);
      const cx = c.x * W + Math.sin(tClock * 0.28 + c.phase) * c.drift;
      const cy = c.y * H + Math.cos(tClock * 0.34 + c.phase) * 2.2;
      const alpha = c.baseAlpha * growth;
      drawHibariVectorCloud(ctx, cx, cy, c.sx * sc, c.sy * sc, alpha, c.flip, c.variant);
    }

    // 2. Delicate perched Hibird on the divider
    let hx = W - 15;
    let hy = H - 12;
    const dividerEl = container.querySelector(isVertical ? '.o-divider-h' : '.o-divider');
    if (
      dividerEl &&
      typeof container.getBoundingClientRect === 'function' &&
      typeof dividerEl.getBoundingClientRect === 'function'
    ) {
      const cRect = container.getBoundingClientRect();
      const dRect = dividerEl.getBoundingClientRect();
      if (dRect.width > 0 && dRect.height > 0) {
        if (isVertical) {
          hx = (dRect.right - cRect.left) - 12;
          hy = (dRect.top - cRect.top) - 4.4;
        } else {
          hx = ((dRect.left + dRect.width / 2) - cRect.left);
          hy = (dRect.top - cRect.top) - 4.2;
        }
      }
    }
    drawPerchedHibird(ctx, tClock, hx, hy, reducedMotion);
  }
});

/**
 * Starts the Hibari Cloud Flame background canvas animation.
 *
 * @param {HTMLElement} container
 */
function startHibariCanvas(container) {
  hibariCanvasController.start(container);
}

/**
 * Stops the Hibari Cloud Flame canvas loop.
 */
function stopHibariCanvas() {
  hibariCanvasController.stop();
}

/**
 * Generates a depth-layered snowflake pool shared by Frostbite and Xmas Night.
 *
 * @param {number} count
 * @returns {Array<object>}
 */
function createSnowFlakesPool(count) {
  return Array.from({ length: count }, (_, idx) => {
    const layer = idx % 3;
    return {
      x: Math.random(),
      y: Math.random(),
      r: layer === 0 ? 0.65 + Math.random() * 0.45 : (layer === 1 ? 1.0 + Math.random() * 0.65 : 1.55 + Math.random() * 0.8),
      vy: layer === 0 ? 7 + Math.random() * 4 : (layer === 1 ? 12 + Math.random() * 6 : 18 + Math.random() * 7),
      alpha: layer === 0 ? 0.25 + Math.random() * 0.2 : (layer === 1 ? 0.4 + Math.random() * 0.25 : 0.58 + Math.random() * 0.3),
      swayAmp: 2.5 + Math.random() * 5,
      phase: Math.random() * Math.PI * 2,
      crystal: layer === 2 && Math.random() > 0.45
    };
  });
}

/**
 * Draws layered falling snowflakes, optionally rendering 6-spoke crystal sparkles.
 */
function drawSnowFlakes(ctx, flakes, count, simTime, dt, W, H, useCrystals) {
  const wind = Math.sin(simTime * 0.42) * 7;
  const total = Math.min(flakes.length, count);
  for (let i = 0; i < total; i++) {
    const flake = flakes[i];
    flake.y += (flake.vy * dt) / H;
    flake.x += (wind * dt) / W;
    if (flake.y > 1.08) {
      flake.y = -0.06;
      flake.x = Math.random();
    }
    if (flake.x > 1.06) flake.x = -0.04;
    if (flake.x < -0.06) flake.x = 1.04;

    const px = flake.x * W + Math.sin(simTime * 1.4 + flake.phase) * flake.swayAmp;
    const py = flake.y * H;

    if (useCrystals && flake.crystal) {
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(simTime * 0.6 + flake.phase);
      ctx.strokeStyle = `rgba(224, 242, 254, ${flake.alpha.toFixed(3)})`;
      ctx.lineWidth = 0.7;
      for (let arm = 0; arm < 3; arm++) {
        ctx.beginPath();
        ctx.moveTo(-flake.r * 1.4, 0);
        ctx.lineTo(flake.r * 1.4, 0);
        ctx.stroke();
        ctx.rotate(Math.PI / 3);
      }
      ctx.restore();
    } else {
      ctx.beginPath();
      ctx.arc(px, py, flake.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(248, 250, 252, ${flake.alpha.toFixed(3)})`;
      ctx.fill();
    }
  }
}

function drawTreeStar(ctx, x, y, outerR, innerR) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (Math.PI / 5) * i - Math.PI / 2;
    const sx = x + Math.cos(angle) * r;
    const sy = y + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  }
  ctx.closePath();
}

function drawWinterfestOrnaments(ctx, specs, simTime) {
  ctx.save();
  ctx.globalAlpha = 0.30;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  specs.forEach(o => {
    if (o.hang) {
      const r = 4.2;
      const sway = Math.sin(simTime * 0.75 + o.phase) * 0.8;
      const cx = o.x + sway;
      const cy = o.y;

      ctx.strokeStyle = 'rgba(245, 208, 138, 0.6)';
      ctx.lineWidth = 0.6;
      ctx.beginPath();
      ctx.moveTo(o.x, 0);
      ctx.lineTo(cx, cy - r);
      ctx.stroke();

      ctx.fillStyle = '#f5d08a';
      ctx.fillRect(cx - 1.2, cy - r - 1.4, 2.4, 1.6);

      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = o.kind === 'baubleRed' ? '#dc2626' : '#d97706';
      ctx.fill();
      ctx.strokeStyle = '#052010';
      ctx.lineWidth = 0.7;
      ctx.stroke();

      if (o.kind === 'baubleRed') {
        ctx.beginPath();
        ctx.moveTo(cx - r + 0.5, cy);
        ctx.lineTo(cx + r - 0.5, cy);
        ctx.strokeStyle = '#f5d08a';
        ctx.lineWidth = 0.75;
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(cx - r * 0.15, cy - r * 0.15, r * 0.55, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(245, 208, 138, 0.35)';
        ctx.fill();
      }

      ctx.beginPath();
      ctx.arc(cx - r * 0.28, cy - r * 0.28, r * 0.35, Math.PI * 1.05, Math.PI * 1.55);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
      ctx.lineWidth = 0.7;
      ctx.stroke();
      return;
    }

    const dx = Math.sin(simTime * 0.7 + o.phase) * 0.4;
    const dy = Math.cos(simTime * 0.85 + o.phase) * 0.4;

    ctx.save();
    ctx.translate(o.x + dx, o.y + dy);
    ctx.rotate(o.rot + Math.sin(simTime * 0.6 + o.phase) * 0.04);
    if (o.flipX) ctx.scale(-1, 1);
    if (o.sc) ctx.scale(o.sc, o.sc);

    if (o.kind === 'candycane') {
      const traceCane = () => {
        ctx.beginPath();
        ctx.moveTo(0, 4.8);
        ctx.lineTo(0, -2.2);
        ctx.arc(-2.1, -2.2, 2.1, 0, Math.PI, true);
      };
      ctx.strokeStyle = '#052010';
      ctx.lineWidth = 3.6;
      traceCane();
      ctx.stroke();

      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 2.4;
      traceCane();
      ctx.stroke();

      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2.4;
      ctx.setLineDash([2.1, 2.1]);
      traceCane();
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (o.kind === 'bell') {
      ctx.fillStyle = '#d97706';
      ctx.beginPath();
      ctx.arc(0, 3.8, 1.0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#facc15';
      ctx.strokeStyle = '#052010';
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(-3.6, 3.2);
      ctx.quadraticCurveTo(-2.7, -3.6, 0, -3.6);
      ctx.quadraticCurveTo(2.7, -3.6, 3.6, 3.2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(0, -4.0, 0.9, 0, Math.PI * 2);
      ctx.fill();
    } else if (o.kind === 'star') {
      drawTreeStar(ctx, 0, 0, 4.5, 2.0);
      ctx.fillStyle = '#fde047';
      ctx.fill();
      ctx.strokeStyle = '#92400e';
      ctx.lineWidth = 0.6;
      ctx.stroke();
    } else if (o.kind === 'stocking') {
      ctx.fillStyle = '#ef4444';
      ctx.strokeStyle = '#052010';
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(-2.0, -3.4);
      ctx.lineTo(1.8, -3.4);
      ctx.lineTo(1.8, 1.4);
      ctx.quadraticCurveTo(4.6, 1.8, 4.4, 3.8);
      ctx.quadraticCurveTo(4.0, 5.2, 0.2, 5.0);
      ctx.quadraticCurveTo(-2.2, 4.8, -2.0, 2.2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(-2.6, -5.0, 5.0, 2.0);
      ctx.strokeRect(-2.6, -5.0, 5.0, 2.0);
    } else if (o.kind === 'bow') {
      ctx.fillStyle = '#ef4444';
      ctx.strokeStyle = '#f5d08a';
      ctx.lineWidth = 0.6;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-4.2, -2.4);
      ctx.lineTo(-4.2, 2.0);
      ctx.closePath();
      ctx.moveTo(0, 0);
      ctx.lineTo(4.2, -2.4);
      ctx.lineTo(4.2, 2.0);
      ctx.closePath();
      ctx.moveTo(-0.4, 0.4);
      ctx.lineTo(-2.8, 4.4);
      ctx.lineTo(-1.1, 4.4);
      ctx.closePath();
      ctx.moveTo(0.4, 0.4);
      ctx.lineTo(2.8, 4.4);
      ctx.lineTo(1.1, 4.4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 0, 1.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
  });

  ctx.restore();
}

const winterfestLoop = createSeasonalCanvasController({
  canvasSelector: '.o-winterfest-canvas',
  verticalClass: 'winterfest-v',
  defaultDims: { hw: 330, hh: 70, vw: 164, vh: 106 },
  createState: (_W, _H, isVertical) => ({
    bokehOrbs: [
      { x: 0.08, y: 0.22, r: 17, phase: 0.0, color: '245, 208, 138' },
      { x: 0.24, y: 0.80, r: 14, phase: 1.4, color: '255, 213, 79' },
      { x: 0.76, y: 0.18, r: 15, phase: 2.8, color: '245, 208, 138' },
      { x: 0.90, y: 0.72, r: 18, phase: 4.1, color: '255, 70, 90' },
      { x: 0.50, y: 0.14, r: 12, phase: 5.0, color: '254, 240, 138' }
    ],
    sparkles: Array.from({ length: 18 }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: 0.5 + Math.random() * 0.85,
      phase: Math.random() * Math.PI * 2
    })),
    ornaments: isVertical
      ? [
        { x: 14, y: 18, kind: 'baubleRed', hang: true, rot: 0, phase: 0.0 },
        { x: 150, y: 18, kind: 'baubleGold', hang: true, rot: 0, phase: 1.2 },
        { x: 16, y: 52, kind: 'candycane', rot: -0.28, sc: 0.9, phase: 2.1 },
        { x: 148, y: 52, kind: 'bell', rot: 0.2, sc: 0.9, phase: 3.0 },
        { x: 16, y: 90, kind: 'star', rot: -0.2, sc: 0.9, phase: 3.9 },
        { x: 148, y: 90, kind: 'stocking', rot: 0.2, sc: 0.9, phase: 4.8 },
        { x: 42, y: 96, kind: 'bow', rot: -0.12, sc: 0.85, phase: 5.5 },
        { x: 122, y: 10, kind: 'star', rot: 0.18, sc: 0.82, phase: 6.1 }
      ]
      : [
        { x: 15, y: 18, kind: 'baubleRed', hang: true, rot: 0, phase: 0.0 },
        { x: 46, y: 10, kind: 'star', rot: -0.18, phase: 0.8 },
        { x: 18, y: 54, kind: 'candycane', rot: -0.32, phase: 1.6 },
        { x: 138, y: 57, kind: 'bell', rot: 0.2, phase: 2.3 },
        { x: 147, y: 12, kind: 'bow', rot: -0.15, phase: 3.0 },
        { x: 196, y: 12, kind: 'candycane', rot: 0.3, flipX: true, phase: 3.7 },
        { x: 192, y: 57, kind: 'star', rot: 0.22, sc: 0.88, phase: 4.4 },
        { x: 284, y: 11, kind: 'bell', rot: -0.2, phase: 5.1 },
        { x: 315, y: 18, kind: 'baubleGold', hang: true, rot: 0, phase: 5.7 },
        { x: 312, y: 54, kind: 'stocking', rot: 0.22, phase: 6.2 }
      ]
  }),
  drawFrame: ({ ctx, W, H, simTime, state }) => {
    state.bokehOrbs.forEach(orb => {
      const pulse = 0.55 + 0.45 * Math.sin(simTime * 0.9 + orb.phase);
      const bx = orb.x * W;
      const by = orb.y * H;
      const alpha = 0.13 * pulse;
      const grad = ctx.createRadialGradient(bx, by, 1, bx, by, orb.r);
      grad.addColorStop(0, `rgba(${orb.color}, ${alpha.toFixed(3)})`);
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(bx, by, orb.r, 0, Math.PI * 2);
      ctx.fill();
    });

    state.sparkles.forEach(sp => {
      const a = 0.08 + 0.28 * Math.pow(0.5 + 0.5 * Math.sin(simTime * 2.2 + sp.phase), 2);
      ctx.beginPath();
      ctx.arc(sp.x * W, sp.y * H, sp.r * 0.72, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(245, 208, 138, ${a.toFixed(3)})`;
      ctx.fill();
    });

    drawWinterfestOrnaments(ctx, state.ornaments, simTime);
  }
});

/**
 * Starts the Winterfest canvas background loop.
 *
 * @param {HTMLElement} container
 */
function startWinterfestCanvas(container) {
  winterfestLoop.start(container);
}

/**
 * Stops the Winterfest canvas background loop.
 */
function stopWinterfestCanvas() {
  winterfestLoop.stop();
}

function drawCornerFrost(ctx, cx, cy, sx, sy) {
  ctx.beginPath();
  ctx.moveTo(cx + sx * 3, cy + sy * 15);
  ctx.lineTo(cx + sx * 3, cy + sy * 3);
  ctx.lineTo(cx + sx * 15, cy + sy * 3);
  ctx.moveTo(cx + sx * 3, cy + sy * 3);
  ctx.lineTo(cx + sx * 11, cy + sy * 11);
  ctx.moveTo(cx + sx * 7, cy + sy * 7);
  ctx.lineTo(cx + sx * 12, cy + sy * 6);
  ctx.moveTo(cx + sx * 7, cy + sy * 7);
  ctx.lineTo(cx + sx * 6, cy + sy * 12);
  ctx.stroke();
}

const frostbiteLoop = createSeasonalCanvasController({
  canvasSelector: '.o-frostbite-canvas',
  verticalClass: 'frostbite-v',
  defaultDims: { hw: 330, hh: 70, vw: 164, vh: 106 },
  createState: () => ({
    flakes: createSnowFlakesPool(42)
  }),
  drawFrame: ({ ctx, W, H, dt, simTime, state }) => {
    ctx.save();
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.24)';
    ctx.lineWidth = 0.85;
    drawCornerFrost(ctx, 0, 0, 1, 1);
    drawCornerFrost(ctx, W, 0, -1, 1);
    drawCornerFrost(ctx, 0, H, 1, -1);
    drawCornerFrost(ctx, W, H, -1, -1);
    ctx.restore();

    drawSnowFlakes(ctx, state.flakes, 40, simTime, dt, W, H, true);
  }
});

/**
 * Starts the Frostbite crystal-snow canvas loop.
 *
 * @param {HTMLElement} container
 */
function startFrostbiteCanvas(container) {
  frostbiteLoop.start(container);
}

/**
 * Stops the Frostbite canvas loop.
 */
function stopFrostbiteCanvas() {
  frostbiteLoop.stop();
}

const giftboxLoop = createSeasonalCanvasController({
  canvasSelector: '.o-giftbox-canvas',
  verticalClass: 'giftbox-v',
  defaultDims: { hw: 330, hh: 70, vw: 164, vh: 106 },
  createState: () => ({
    dust: Array.from({ length: 32 }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: 0.55 + Math.random() * 0.95,
      vy: 8 + Math.random() * 12,
      alpha: 0.22 + Math.random() * 0.48,
      phase: Math.random() * Math.PI * 2
    }))
  }),
  drawFrame: ({ ctx, W, H, dt, simTime, state }) => {
    state.dust.forEach(p => {
      p.y += (p.vy * 0.65 * dt) / H;
      if (p.y > 1.05) {
        p.y = -0.05;
        p.x = Math.random();
      }
      const shimmer = 0.55 + 0.45 * Math.sin(simTime * 1.8 + p.phase);
      ctx.beginPath();
      ctx.arc(p.x * W, p.y * H, p.r * 0.9, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(245, 208, 138, ${(p.alpha * shimmer).toFixed(3)})`;
      ctx.fill();
    });

    const cycle = (simTime * 0.1) % 1;
    if (cycle < 0.24) {
      const t = cycle / 0.24;
      const xCenter = -0.3 * W + t * (W * 1.6);
      const grad = ctx.createLinearGradient(xCenter - 36, 0, xCenter + 36, H);
      grad.addColorStop(0, 'rgba(245, 208, 138, 0)');
      grad.addColorStop(0.5, 'rgba(255, 245, 210, 0.110)');
      grad.addColorStop(1, 'rgba(245, 208, 138, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
    }
  }
});

/**
 * Starts the Gift Box gold-dust canvas loop.
 *
 * @param {HTMLElement} container
 */
function startGiftboxCanvas(container) {
  giftboxLoop.start(container);
}

/**
 * Stops the Gift Box canvas loop.
 */
function stopGiftboxCanvas() {
  giftboxLoop.stop();
}

function drawXmasNightGroundCottageSnowman(ctx, W, H, isVertical, simTime) {
  const groundHeight = isVertical ? 8 : 6;
  const baseY = H - groundHeight;
  const sx = isVertical ? W - 14 : W - 13;
  const cx = isVertical ? 20 : 23;

  const surfaceY = x => baseY
    + 0.9 * Math.sin(x * 0.06)
    + 0.45 * Math.sin(x * 0.17 + 1.3)
    + 0.2 * Math.sin(x * 0.41 + 2.1)
    - 2.0 * Math.exp(-Math.pow((x - sx) / 14, 2));

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(0, H);
  for (let x = 0; x <= W; x += 2) {
    ctx.lineTo(x, surfaceY(x));
  }
  ctx.lineTo(W, H);
  ctx.closePath();

  const snowGrad = ctx.createLinearGradient(0, baseY - 3, 0, H);
  snowGrad.addColorStop(0, 'rgba(241, 245, 249, 0.38)');
  snowGrad.addColorStop(1, 'rgba(203, 213, 225, 0.30)');
  ctx.fillStyle = snowGrad;
  ctx.fill();

  ctx.beginPath();
  for (let x = 0; x <= W; x += 2) {
    if (x === 0) ctx.moveTo(x, surfaceY(x));
    else ctx.lineTo(x, surfaceY(x));
  }
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.lineWidth = 0.6;
  ctx.stroke();

  const cy = surfaceY(cx) + 1;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1.22, 1.22);
  ctx.globalAlpha = 0.44;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  ctx.fillStyle = '#334155';
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 0.7;
  ctx.fillRect(-6.5, -17.5, 3, 5.5);
  ctx.strokeRect(-6.5, -17.5, 3, 5.5);

  for (let i = 0; i < 3; i++) {
    const phase = (simTime * 0.45 + i * 0.33) % 1;
    const py = -19.5 - phase * 7;
    const px = -5.0 + Math.sin(phase * Math.PI * 2 + i) * 1.4;
    const pr = 1.0 + phase * 1.1;
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(226, 232, 240, ${(0.75 * (1 - phase)).toFixed(3)})`;
    ctx.fill();
  }

  ctx.fillStyle = '#334155';
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 0.8;
  ctx.fillRect(-8, -9.5, 16, 9.5);
  ctx.strokeRect(-8, -9.5, 16, 9.5);

  ctx.fillStyle = '#475569';
  ctx.beginPath();
  ctx.moveTo(-10.5, -9.2);
  ctx.lineTo(0, -16.8);
  ctx.lineTo(10.5, -9.2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = 'rgba(241, 245, 249, 0.85)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-10.5, -9.2);
  ctx.lineTo(0, -16.8);
  ctx.lineTo(10.5, -9.2);
  ctx.stroke();

  ctx.fillStyle = '#1e293b';
  ctx.fillRect(-5.2, -5.5, 3.4, 5.5);

  ctx.fillStyle = '#fde047';
  ctx.fillRect(0.8, -6.8, 4.2, 4.0);
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.moveTo(2.9, -6.8);
  ctx.lineTo(2.9, -2.8);
  ctx.moveTo(0.8, -4.8);
  ctx.lineTo(5.0, -4.8);
  ctx.stroke();
  ctx.restore();

  const sy = surfaceY(sx) + 1;
  const outlineColor = '#27272a';
  ctx.save();
  ctx.translate(sx, sy);
  ctx.scale(0.82, 0.82);
  ctx.globalAlpha = 0.7;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  ctx.strokeStyle = '#3f2a17';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(-5, -9);
  ctx.lineTo(-11, -13.5);
  ctx.moveTo(-9.2, -12.2);
  ctx.lineTo(-9.6, -15.4);
  ctx.moveTo(-9.2, -12.2);
  ctx.lineTo(-12.6, -11.4);
  ctx.moveTo(5, -9);
  ctx.lineTo(11, -13.5);
  ctx.moveTo(9.2, -12.2);
  ctx.lineTo(9.6, -15.4);
  ctx.moveTo(9.2, -12.2);
  ctx.lineTo(12.6, -11.4);
  ctx.stroke();

  ctx.strokeStyle = outlineColor;
  ctx.fillStyle = '#e5e7eb';
  ctx.beginPath();
  ctx.arc(0, -6.2, 6.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, -15.6, 4.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#ef4444';
  ctx.lineWidth = 0.7;
  ctx.fillRect(-4.6, -12.4, 9.2, 2.1);
  ctx.strokeRect(-4.6, -12.4, 9.2, 2.1);
  ctx.beginPath();
  ctx.moveTo(1.2, -10.6);
  ctx.lineTo(3.7, -10.6);
  ctx.lineTo(3.3, -6.4);
  ctx.lineTo(0.9, -6.8);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = outlineColor;
  ctx.beginPath();
  ctx.moveTo(-0.6 + 0.6, -8.4);
  ctx.arc(-0.6, -8.4, 0.6, 0, Math.PI * 2);
  ctx.moveTo(-0.6 + 0.6, -6.0);
  ctx.arc(-0.6, -6.0, 0.6, 0, Math.PI * 2);
  ctx.moveTo(-0.6 + 0.6, -3.6);
  ctx.arc(-0.6, -3.6, 0.6, 0, Math.PI * 2);
  ctx.moveTo(-1.6 + 0.7, -16.6);
  ctx.arc(-1.6, -16.6, 0.7, 0, Math.PI * 2);
  ctx.moveTo(1.4 + 0.7, -16.6);
  ctx.arc(1.4, -16.6, 0.7, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#f97316';
  ctx.lineWidth = 0.5;
  ctx.beginPath();
  ctx.moveTo(0.2, -15.3);
  ctx.lineTo(3.9, -14.6);
  ctx.lineTo(0.2, -14.0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.save();
  ctx.translate(0, -19.6);
  ctx.rotate(-0.14);
  ctx.fillStyle = '#3b5f7d';
  ctx.strokeStyle = outlineColor;
  ctx.lineWidth = 0.8;
  ctx.fillRect(-5.2, -0.8, 10.4, 1.6);
  ctx.strokeRect(-5.2, -0.8, 10.4, 1.6);
  ctx.fillRect(-3.4, -6.4, 6.8, 5.6);
  ctx.strokeRect(-3.4, -6.4, 6.8, 5.6);
  ctx.fillStyle = '#24425b';
  ctx.fillRect(-3.4, -2.2, 6.8, 1.2);
  ctx.restore();

  ctx.restore();
  ctx.restore();
}

function drawXmasNightSleighAndReindeer(ctx, W, isVertical, simTime, container) {
  let ox = W * 0.36;
  if (!isVertical) {
    const badgeEl = container.querySelector('.o-rank-badge');
    if (badgeEl && typeof badgeEl.getBoundingClientRect === 'function') {
      const cRect = container.getBoundingClientRect();
      const bRect = badgeEl.getBoundingClientRect();
      const badgeRight = (bRect.width > 0 && cRect.width > 0) ? (bRect.right - cRect.left) : 0;
      ox = badgeRight > 0 ? badgeRight + 2.5 : W * 0.48;
    } else {
      ox = W * 0.48;
    }
  }
  const oy = (isVertical ? 44 : 15) + Math.sin(simTime * 1.1) * (isVertical ? 0.5 : 0.6);
  const sc = isVertical ? 0.68 : 0.86;

  ctx.save();
  ctx.translate(ox, oy);
  ctx.rotate(-0.045);
  ctx.scale(sc, sc);
  ctx.globalAlpha = 0.52;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.strokeStyle = '#dbeafe';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(0, 5.5);
  ctx.lineTo(17, 5.5);
  ctx.quadraticCurveTo(21, 5.5, 20.5, 1.8);
  ctx.moveTo(4, 5.5);
  ctx.lineTo(4, 3.0);
  ctx.moveTo(14, 5.5);
  ctx.lineTo(14, 3.0);
  ctx.stroke();

  ctx.fillStyle = '#dbeafe';
  ctx.beginPath();
  ctx.moveTo(1, 0);
  ctx.lineTo(0, -3.5);
  ctx.quadraticCurveTo(4, -2.0, 8, -1.2);
  ctx.lineTo(17.5, -2.5);
  ctx.lineTo(16.5, 3.2);
  ctx.lineTo(2, 3.2);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#cbd5e1';
  ctx.beginPath();
  ctx.arc(4.6, -3.3, 2.7, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#dc2626';
  ctx.beginPath();
  ctx.arc(10.8, -2.5, 2.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#f1f5f9';
  ctx.beginPath();
  ctx.arc(11.0, -5.2, 1.75, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(12.1, -4.6, 1.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#ef4444';
  ctx.beginPath();
  ctx.moveTo(9.4, -6.2);
  ctx.quadraticCurveTo(10.6, -10.2, 6.8, -8.4);
  ctx.quadraticCurveTo(9.2, -7.2, 12.4, -6.2);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(9.2, -6.2);
  ctx.lineTo(12.6, -6.2);
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(6.6, -8.3, 0.95, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(245, 208, 138, 0.7)';
  ctx.lineWidth = 0.55;
  ctx.beginPath();
  ctx.moveTo(13, -3.0);
  ctx.lineTo(26, -3.1);
  ctx.lineTo(40, -3.8);
  ctx.lineTo(54, -4.5);
  ctx.stroke();

  const reindeerOffsets = [
    { dx: 24, dy: -0.5, lead: false },
    { dx: 38, dy: -1.3, lead: false },
    { dx: 52, dy: -2.1, lead: true }
  ];

  reindeerOffsets.forEach(({ dx, dy, lead }) => {
    ctx.save();
    ctx.translate(dx, dy);

    ctx.fillStyle = '#dbeafe';
    ctx.strokeStyle = '#dbeafe';
    ctx.beginPath();
    ctx.ellipse(3.6, -2.7, 3.6, 1.45, -0.05, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(-0.2, -3.2, 0.65, 0, Math.PI * 2);
    ctx.fill();

    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.moveTo(6.2, -3.1);
    ctx.lineTo(7.8, -5.0);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(8.2, -5.2, 1.35, 0, Math.PI * 2);
    ctx.arc(9.3, -4.9, 0.85, 0, Math.PI * 2);
    ctx.fill();

    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(7.4, -6.0);
    ctx.lineTo(6.6, -6.9);
    ctx.stroke();

    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(1.2, -1.7);
    ctx.lineTo(-0.8, 0.4);
    ctx.moveTo(2.0, -1.7);
    ctx.lineTo(0.8, 0.7);
    ctx.moveTo(5.6, -2.0);
    ctx.lineTo(7.8, -0.2);
    ctx.moveTo(4.9, -1.9);
    ctx.lineTo(6.4, 0.6);
    ctx.stroke();

    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(7.8, -6.3);
    ctx.lineTo(7.3, -8.5);
    ctx.moveTo(7.6, -7.4);
    ctx.lineTo(6.4, -7.9);
    ctx.moveTo(8.5, -6.3);
    ctx.lineTo(9.0, -8.3);
    ctx.moveTo(8.7, -7.3);
    ctx.lineTo(9.9, -7.7);
    ctx.stroke();

    if (lead) {
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(10.1, -5.0, 0.9, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  });

  ctx.restore();
}

function drawXmasNightStreetLamp(ctx, W, H, isVertical, simTime, container) {
  let divX = W * 0.525;
  let divY = H * 0.5;
  const dividerEl = container.querySelector(isVertical ? '.o-divider-h' : '.o-divider');
  if (
    dividerEl &&
    typeof dividerEl.getBoundingClientRect === 'function' &&
    typeof container.getBoundingClientRect === 'function'
  ) {
    const cRect = container.getBoundingClientRect();
    const dRect = dividerEl.getBoundingClientRect();
    if (dRect.width > 0 && cRect.width > 0) {
      divX = (dRect.left + dRect.width / 2) - cRect.left;
    }
    if (dRect.height > 0 && cRect.height > 0) {
      divY = (dRect.top + dRect.height / 2) - cRect.top;
    }
  }

  if (isVertical) {
    const pulse = 0.8 + 0.2 * Math.sin(simTime * 2.4);
    ctx.save();
    ctx.globalAlpha = 0.72;
    const halo = ctx.createRadialGradient(W * 0.5, divY, 0.5, W * 0.5, divY, 5.5);
    halo.addColorStop(0, `rgba(254, 240, 138, ${(0.36 * pulse).toFixed(3)})`);
    halo.addColorStop(1, 'rgba(254, 240, 138, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(W * 0.5, divY, 5.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(W * 0.5, divY, 1.6, 0, Math.PI * 2);
    ctx.fillStyle = '#fef9c3';
    ctx.fill();
    ctx.restore();
    return;
  }

  const groundY = (H - 6) +
    0.9 * Math.sin(divX * 0.06) +
    0.45 * Math.sin(divX * 0.17 + 1.3) +
    0.2 * Math.sin(divX * 0.41 + 2.1) +
    0.5;
  const pulse = 0.82 + 0.18 * Math.sin(simTime * 2.2);
  const postH = Math.max(4, groundY - 37.5);

  ctx.save();
  const halo = ctx.createRadialGradient(divX, 29.5, 0.8, divX, 29.5, 12);
  halo.addColorStop(0, `rgba(254, 240, 138, ${(0.28 * pulse).toFixed(3)})`);
  halo.addColorStop(0.55, `rgba(251, 191, 36, ${(0.075 * pulse).toFixed(3)})`);
  halo.addColorStop(1, 'rgba(251, 191, 36, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(divX, 29.5, 12, 0, Math.PI * 2);
  ctx.fill();

  ctx.globalAlpha = 0.72;

  ctx.fillStyle = '#1e293b';
  ctx.fillRect(divX - 2.6, groundY - 1.8, 5.2, 2.0);
  ctx.fillStyle = '#334155';
  ctx.fillRect(divX - 1.6, groundY - 4.0, 3.2, 2.4);

  ctx.fillStyle = '#475569';
  ctx.fillRect(divX - 0.75, 33.5, 1.5, postH);
  ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
  ctx.fillRect(divX - 0.5, 33.5, 0.55, postH);

  ctx.fillStyle = '#334155';
  ctx.fillRect(divX - 3.2, 35.1, 6.4, 0.9);
  ctx.fillStyle = '#ef4444';
  ctx.beginPath();
  ctx.arc(divX, 35.5, 1.05, 0, Math.PI * 2);
  ctx.fill();

  const glassGrad = ctx.createLinearGradient(divX, 26.8, divX, 33.2);
  glassGrad.addColorStop(0, '#fef9c3');
  glassGrad.addColorStop(1, '#f59e0b');
  ctx.fillStyle = glassGrad;
  ctx.beginPath();
  ctx.moveTo(divX - 2.6, 26.8);
  ctx.lineTo(divX + 2.6, 26.8);
  ctx.lineTo(divX + 1.8, 33.2);
  ctx.lineTo(divX - 1.8, 33.2);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 0.65;
  ctx.stroke();

  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.moveTo(divX - 3.3, 26.8);
  ctx.lineTo(divX, 24.5);
  ctx.lineTo(divX + 3.3, 26.8);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = 'rgba(248, 250, 252, 0.85)';
  ctx.lineWidth = 0.85;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(divX - 2.4, 25.9);
  ctx.quadraticCurveTo(divX, 24.2, divX + 2.4, 25.9);
  ctx.stroke();
  ctx.restore();
}

const xmasNightLoop = createSeasonalCanvasController({
  canvasSelector: '.o-xmas-night-canvas',
  verticalClass: 'xmas-night-v',
  defaultDims: { hw: 330, hh: 70, vw: 164, vh: 106 },
  createState: () => ({
    stars: Array.from({ length: 28 }, () => ({
      x: Math.random(),
      y: 0.06 + Math.random() * 0.66,
      r: 0.45 + Math.random() * 0.45,
      baseAlpha: 0.25 + Math.random() * 0.45,
      freq: 0.7 + Math.random() * 1.4,
      phase: Math.random() * Math.PI * 2
    })),
    flakes: createSnowFlakesPool(42)
  }),
  drawFrame: ({ ctx, W, H, isVertical, dt, simTime, state, container }) => {
    state.stars.forEach(star => {
      const twinkle = 0.55 + 0.45 * Math.sin(simTime * star.freq + star.phase);
      ctx.beginPath();
      ctx.arc(star.x * W, star.y * H, star.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(248, 250, 252, ${(star.baseAlpha * twinkle).toFixed(3)})`;
      ctx.fill();
    });

    drawXmasNightSleighAndReindeer(ctx, W, isVertical, simTime, container);
    drawXmasNightGroundCottageSnowman(ctx, W, H, isVertical, simTime);
    drawXmasNightStreetLamp(ctx, W, H, isVertical, simTime, container);
    drawSnowFlakes(ctx, state.flakes, 38, simTime, dt, W, H, false);
  }
});

/**
 * Starts the Xmas Night sky, sleigh, cottage, snowman, and snow canvas loop.
 *
 * @param {HTMLElement} container
 */
function startXmasNightCanvas(container) {
  xmasNightLoop.start(container);
}

/**
 * Stops the Xmas Night canvas loop.
 */
function stopXmasNightCanvas() {
  xmasNightLoop.stop();
}

function drawNativityAngel(ctx, x, y, sc, phase, simTime) {
  const bob = Math.sin(simTime * 1.3 + phase) * 0.7;
  const flap = Math.sin(simTime * 2.4 + phase) * 0.12;
  ctx.save();
  ctx.translate(x, y + bob);
  ctx.scale(sc, sc);

  ctx.fillStyle = '#e0e7ff';
  [-1, 1].forEach(side => {
    ctx.save();
    ctx.rotate(side * (0.35 + flap));
    ctx.beginPath();
    ctx.moveTo(0, -1);
    ctx.quadraticCurveTo(side * 6, -6, side * 7.5, -1.5);
    ctx.quadraticCurveTo(side * 5, -0.5, side * 1, 1.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  });

  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.moveTo(-1.6, -1);
  ctx.lineTo(1.6, -1);
  ctx.lineTo(3.2, 6);
  ctx.quadraticCurveTo(0, 7, -3.2, 6);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#fde7c8';
  ctx.beginPath();
  ctx.arc(0, -3, 1.6, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#fde68a';
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.ellipse(0, -5.4, 1.9, 0.7, 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = '#fcd34d';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(1.2, -2.4);
  ctx.lineTo(5.6, -4.6);
  ctx.stroke();

  ctx.fillStyle = '#fcd34d';
  ctx.beginPath();
  ctx.moveTo(5.2, -5.4);
  ctx.lineTo(6.8, -5.0);
  ctx.lineTo(6.0, -3.8);
  ctx.closePath();
  ctx.fill();

  const t = (simTime * 0.35 + phase) % 1;
  const nx = 7 + t * 8;
  const ny = -4 - t * 6;
  const noteColor = `rgba(253, 230, 138, ${(0.95 * (1 - t)).toFixed(3)})`;
  ctx.save();
  ctx.globalAlpha = 0.78;
  ctx.fillStyle = noteColor;
  ctx.beginPath();
  ctx.ellipse(nx, ny, 1.25, 0.95, -0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = noteColor;
  ctx.lineWidth = 0.65;
  ctx.beginPath();
  ctx.moveTo(nx + 1.1, ny);
  ctx.lineTo(nx + 1.1, ny - 3.8);
  ctx.lineTo(nx + 2.6, ny - 3.0);
  ctx.stroke();
  ctx.restore();

  ctx.restore();
}

function drawNativityMage(ctx, x, baseY, sc, robe, phase, simTime) {
  const step = Math.sin(simTime * 3.2 + phase);
  ctx.save();
  ctx.translate(x, baseY - Math.abs(step) * 0.5);
  ctx.scale(sc, sc);

  ctx.fillStyle = robe;
  ctx.beginPath();
  ctx.moveTo(-1.8, -11);
  ctx.lineTo(1.6, -11);
  ctx.lineTo(4.2, 0);
  ctx.lineTo(-4.0, 0);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = '#fde68a';
  ctx.lineWidth = 0.5;
  ctx.beginPath();
  ctx.moveTo(-4, 0);
  ctx.lineTo(4.2, 0);
  ctx.stroke();

  ctx.fillStyle = '#f1d3b0';
  ctx.beginPath();
  ctx.arc(0.3, -12.8, 1.7, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#fcd34d';
  ctx.beginPath();
  ctx.moveTo(-1.5, -14.2);
  ctx.lineTo(-1.5, -16.4);
  ctx.lineTo(-0.7, -15.2);
  ctx.lineTo(0.3, -16.8);
  ctx.lineTo(1.2, -15.2);
  ctx.lineTo(2.0, -16.4);
  ctx.lineTo(2.0, -14.2);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#fde68a';
  ctx.fillRect(2.4, -8.4, 2.6, 2.2);

  ctx.strokeStyle = '#a8a29e';
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.moveTo(-3.2, 0.2);
  ctx.lineTo(-2.4 + step * 0.4, -14.5);
  ctx.stroke();

  ctx.restore();
}

function drawNativitySheep(ctx, x, baseY, sc) {
  ctx.save();
  ctx.translate(x, baseY);
  ctx.scale(sc, sc);

  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.arc(-2, -3.2, 2.0, 0, Math.PI * 2);
  ctx.arc(0, -3.8, 2.2, 0, Math.PI * 2);
  ctx.arc(2, -3.2, 2.0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#57534e';
  ctx.beginPath();
  ctx.ellipse(4.0, -3.8, 1.3, 1.0, 0.3, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#57534e';
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.moveTo(-1.6, -1.4);
  ctx.lineTo(-1.6, 0);
  ctx.moveTo(1.6, -1.4);
  ctx.lineTo(1.6, 0);
  ctx.stroke();

  ctx.restore();
}

function drawNativityStable(ctx, cx, baseY, sc, tw) {
  ctx.save();
  ctx.translate(cx, baseY);
  ctx.scale(sc, sc);

  ctx.strokeStyle = '#d6b98c';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(-15, 0);
  ctx.lineTo(-15, -17);
  ctx.moveTo(15, 0);
  ctx.lineTo(15, -17);
  ctx.stroke();

  const innerGlow = ctx.createRadialGradient(0, -6, 1, 0, -6, 16);
  innerGlow.addColorStop(0, `rgba(253, 230, 138, ${(0.35 * tw).toFixed(3)})`);
  innerGlow.addColorStop(1, 'rgba(253, 230, 138, 0)');
  ctx.fillStyle = innerGlow;
  ctx.fillRect(-15, -17, 30, 17);

  ctx.fillStyle = '#c8a676';
  ctx.beginPath();
  ctx.moveTo(-19, -16);
  ctx.lineTo(0, -24);
  ctx.lineTo(19, -16);
  ctx.lineTo(17, -14.5);
  ctx.lineTo(0, -21.5);
  ctx.lineTo(-17, -14.5);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#a8a29e';
  ctx.beginPath();
  ctx.ellipse(-13, -13.2, 2.2, 1.4, -0.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(-15, -12.4, 1.2, 1.0, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-12, -14.4);
  ctx.lineTo(-11.6, -17);
  ctx.lineTo(-11, -14.6);
  ctx.closePath();
  ctx.moveTo(-13, -14.5);
  ctx.lineTo(-13.2, -17.1);
  ctx.lineTo(-12.4, -14.6);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#93c5fd';
  ctx.beginPath();
  ctx.moveTo(-11, 0);
  ctx.quadraticCurveTo(-11.5, -6, -9, -9);
  ctx.quadraticCurveTo(-7, -10.5, -6, -8);
  ctx.lineTo(-5, 0);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#f1d3b0';
  ctx.beginPath();
  ctx.arc(-8.2, -9.6, 1.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#bfdbfe';
  ctx.beginPath();
  ctx.arc(-8.4, -9.9, 1.9, Math.PI * 0.9, Math.PI * 2.1);
  ctx.fill();

  ctx.fillStyle = '#a47a4a';
  ctx.beginPath();
  ctx.moveTo(-4, -1);
  ctx.lineTo(4, -1);
  ctx.lineTo(5.5, -4.2);
  ctx.lineTo(-5.5, -4.2);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = '#a47a4a';
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.moveTo(-3.5, -1);
  ctx.lineTo(-4.5, 0);
  ctx.moveTo(3.5, -1);
  ctx.lineTo(4.5, 0);
  ctx.stroke();

  ctx.strokeStyle = '#fcd34d';
  ctx.lineWidth = 0.5;
  ctx.beginPath();
  ctx.moveTo(-4.8, -4.4);
  ctx.lineTo(-2.2, -4.4);
  ctx.moveTo(-1.2, -4.4);
  ctx.lineTo(1.6, -4.4);
  ctx.moveTo(2.4, -4.4);
  ctx.lineTo(4.8, -4.4);
  ctx.stroke();

  ctx.fillStyle = '#fff7ed';
  ctx.beginPath();
  ctx.ellipse(0, -5.2, 3.0, 1.3, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(-2.4, -5.6, 1.1, 0, Math.PI * 2);
  ctx.fill();

  const babyGlow = ctx.createRadialGradient(-2.4, -5.8, 0.5, -2.4, -5.8, 4.5);
  babyGlow.addColorStop(0, `rgba(254, 243, 199, ${(0.8 * tw).toFixed(3)})`);
  babyGlow.addColorStop(1, 'rgba(254, 243, 199, 0)');
  ctx.fillStyle = babyGlow;
  ctx.beginPath();
  ctx.arc(-2.4, -5.8, 4.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#d6b98c';
  ctx.beginPath();
  ctx.moveTo(7, -12);
  ctx.lineTo(9.6, -12);
  ctx.lineTo(11.8, 0);
  ctx.lineTo(5.6, 0);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#f1d3b0';
  ctx.beginPath();
  ctx.arc(8.4, -13.6, 1.6, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#a8a29e';
  ctx.beginPath();
  ctx.arc(8.6, -12.6, 1.0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#a47a4a';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(12.6, 0);
  ctx.lineTo(12.2, -16.5);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(11.4, -16.5, 0.8, 0, Math.PI, true);
  ctx.stroke();

  ctx.restore();
}

const silentNightLoop = createSeasonalCanvasController({
  canvasSelector: '.o-silent-night-canvas',
  verticalClass: 'silent-night-v',
  defaultDims: { hw: 330, hh: 70, vw: 164, vh: 106 },
  createState: () => ({
    stars: Array.from({ length: 22 }, () => ({
      x: Math.random(),
      y: 0.04 + Math.random() * 0.5,
      r: 0.4 + Math.random() * 0.45,
      baseAlpha: 0.22 + Math.random() * 0.4,
      freq: 0.6 + Math.random() * 1.3,
      phase: Math.random() * Math.PI * 2
    }))
  }),
  drawFrame: ({ ctx, W, H, isVertical, simTime, state }) => {
    const tw = 0.75 + 0.25 * Math.sin(simTime * 1.6);

    state.stars.forEach(s => {
      const twinkle = 0.55 + 0.45 * Math.sin(simTime * s.freq + s.phase);
      ctx.beginPath();
      ctx.arc(s.x * W, s.y * H, s.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(254, 249, 231, ${(s.baseAlpha * twinkle).toFixed(3)})`;
      ctx.fill();
    });

    const sx = isVertical ? W * 0.5 : W * 0.57;
    const sy = isVertical ? 6 : 7;
    const stableX = isVertical ? W - 26 : W - 26.5;
    const fsc = isVertical ? 0.72 : 1;

    const groundTop = H - (isVertical ? 9 : 7);
    const duneY = x => groundTop + 1.4 * Math.sin(x * 0.035 + 0.6) + 0.7 * Math.sin(x * 0.11 + 1.9);

    const roofY = duneY(stableX) - 23 * fsc;
    const beamGrad = ctx.createLinearGradient(sx, sy, stableX, roofY);
    beamGrad.addColorStop(0, 'rgba(253, 230, 138, 0.080)');
    beamGrad.addColorStop(1, 'rgba(253, 230, 138, 0.02)');
    ctx.fillStyle = beamGrad;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(stableX - 9 * fsc, roofY);
    ctx.lineTo(stableX + 9 * fsc, roofY);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let x = 0; x <= W; x += 2) {
      ctx.lineTo(x, duneY(x));
    }
    ctx.lineTo(W, duneY(W));
    ctx.lineTo(W, H);
    ctx.closePath();
    const duneGrad = ctx.createLinearGradient(0, groundTop - 2, 0, H);
    duneGrad.addColorStop(0, 'rgba(120, 86, 52, 0.42)');
    duneGrad.addColorStop(1, 'rgba(74, 52, 32, 0.55)');
    ctx.fillStyle = duneGrad;
    ctx.fill();

    ctx.beginPath();
    for (let x = 0; x <= W; x += 2) {
      if (x === 0) ctx.moveTo(x, duneY(x));
      else ctx.lineTo(x, duneY(x));
    }
    ctx.lineTo(W, duneY(W));
    ctx.strokeStyle = 'rgba(253, 230, 138, 0.22)';
    ctx.lineWidth = 0.6;
    ctx.stroke();

    ctx.save();
    ctx.globalAlpha = 0.34;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (isVertical) {
      drawNativityAngel(ctx, 10, 10, 0.58, 0, simTime);
      drawNativityAngel(ctx, 24, 6.5, 0.55, 1.7, simTime);
      drawNativityAngel(ctx, 39, 9.5, 0.52, 3.1, simTime);
      drawNativityAngel(ctx, 53, 13.5, 0.48, 4.4, simTime);
    } else {
      drawNativityAngel(ctx, 10, 9, 0.75, 0, simTime);
      drawNativityAngel(ctx, 27, 6, 0.7, 1.7, simTime);
      drawNativityAngel(ctx, 45, 8, 0.68, 3.1, simTime);
      drawNativityAngel(ctx, 62, 12, 0.62, 4.4, simTime);
    }

    const magiX = isVertical ? [W * 0.10, W * 0.195, W * 0.29] : [W * 0.44, W * 0.48, W * 0.52];
    const magiSc = isVertical ? 0.72 : 0.95;
    const magiRobes = ['#c4b5fd', '#fca5a5', '#93c5fd'];
    const magiPhases = [0, 1.1, 2.2];
    magiX.forEach((mx, i) => {
      drawNativityMage(ctx, mx, duneY(mx) + 0.5, magiSc, magiRobes[i], magiPhases[i], simTime);
    });

    drawNativitySheep(ctx, stableX - 25 * fsc, duneY(stableX - 25 * fsc) + 0.3, 0.9 * fsc);
    drawNativitySheep(ctx, stableX - 31 * fsc, duneY(stableX - 31 * fsc) + 0.3, 0.65 * fsc);

    drawNativityStable(ctx, stableX, duneY(stableX) + 0.5, fsc, tw);
    ctx.restore();

    const starGlow = ctx.createRadialGradient(sx, sy, 0.5, sx, sy, 10);
    starGlow.addColorStop(0, `rgba(254, 243, 199, ${(0.55 * tw).toFixed(3)})`);
    starGlow.addColorStop(1, 'rgba(254, 243, 199, 0)');
    ctx.fillStyle = starGlow;
    ctx.beginPath();
    ctx.arc(sx, sy, 10, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = `rgba(255, 251, 235, ${(0.9 * tw).toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(sx, sy - 4.5);
    ctx.quadraticCurveTo(sx + 0.6, sy - 0.6, sx + 3.6, sy);
    ctx.quadraticCurveTo(sx + 0.6, sy + 0.6, sx, sy + 7.5);
    ctx.quadraticCurveTo(sx - 0.6, sy + 0.6, sx - 3.6, sy);
    ctx.quadraticCurveTo(sx - 0.6, sy - 0.6, sx, sy - 4.5);
    ctx.closePath();
    ctx.fill();
  }
});

/**
 * Starts the Silent Night nativity scene canvas loop.
 *
 * @param {HTMLElement} container
 */
function startSilentNightCanvas(container) {
  silentNightLoop.start(container);
}

/**
 * Stops the Silent Night canvas loop.
 */
function stopSilentNightCanvas() {
  silentNightLoop.stop();
}

const rankSnowLoop = createSeasonalCanvasController({
  canvasSelector: '.o-rank-snow-canvas',
  verticalClass: 'xmas-night-v',
  defaultDims: { hw: 96, hh: 24, vw: 96, vh: 24 },
  useParentBox: true,
  createState: () => ({
    flakes: Array.from({ length: 18 }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: 0.55 + Math.random() * 0.65,
      vy: 14 + Math.random() * 11,
      alpha: 0.34 + Math.random() * 0.44,
      phase: Math.random() * Math.PI * 2
    }))
  }),
  drawFrame: ({ ctx, W, H, dt, simTime, state, container }) => {
    const isSilentNight = container.classList.contains('silent-night-h') || container.classList.contains('silent-night-v');
    state.flakes.forEach(flake => {
      if (isSilentNight) {
        flake.y -= (flake.vy * 0.25 * dt) / H;
        if (flake.y < -0.08) {
          flake.y = 1.08;
          flake.x = Math.random();
        }
        const px = flake.x * W + Math.sin(simTime * 1.8 + flake.phase) * 1.5;
        const py = flake.y * H;
        const alpha = Math.max(0, flake.alpha * (0.45 + 0.55 * Math.sin(simTime * 2.2 + flake.phase)));
        ctx.beginPath();
        ctx.arc(px, py, flake.r * 0.85, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(253, 230, 138, ${alpha.toFixed(3)})`;
        ctx.fill();
      } else {
        flake.y += (flake.vy * dt) / H;
        if (flake.y > 1.08) {
          flake.y = -0.08;
          flake.x = Math.random();
        }
        const px = flake.x * W + Math.sin(simTime * 1.8 + flake.phase) * 1.5;
        const py = flake.y * H;
        ctx.beginPath();
        ctx.arc(px, py, flake.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 255, 255, ${(flake.alpha * 0.8).toFixed(3)})`;
        ctx.fill();
      }
    });
  }
});

/**
 * Starts micro snow across the Unreal rank badge on Xmas Night.
 *
 * @param {HTMLElement} container
 */
function startRankSnowCanvas(container) {
  rankSnowLoop.start(container);
}

/**
 * Stops the rank badge micro snow loop.
 */
function stopRankSnowCanvas() {
  rankSnowLoop.stop();
}
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Maps a rank string to its CSS tier class.
 * Ensures non-Unreal tiers and Unranked do not inherit Unreal visual effects.
 *
 * @param {string} rankStr - Display rank string (e.g., '#5 Unreal', 'Champion III', 'Unranked').
 * @returns {string} CSS class name.
 */
function resolveRankClass(rankStr) {
  const lower = (rankStr || '').toLowerCase();
  if (lower.includes('unranked')) return 'rank-unranked';
  if (lower.includes('champion')) return 'rank-champion';
  if (lower.includes('elite')) return 'rank-elite';
  if (lower.includes('diamond')) return 'rank-diamond';
  if (lower.includes('platinum')) return 'rank-platinum';
  if (lower.includes('gold')) return 'rank-gold';
  if (lower.includes('silver')) return 'rank-silver';
  if (lower.includes('bronze')) return 'rank-bronze';
  return 'rank-unreal';
}

function updateOverlay(data) {
  const container = getActiveLayoutContainer();

  if (!data || !data.days || data.days.length === 0) return;

  const today = data.days[0];
  const username = data.username || 'unknown';
  const effectiveMode = data.mode || ACTIVE_MODE;
  const modeKey = effectiveMode === 'reload' ? '_reload' : '';
  const todayStr = new Date().toISOString().split('T')[0];

  // --- PERSISTENCE FAIL-SAFE (V4.4) ---
  // Only hydrate from same-day localStorage on transient glitches — never across days/seasons,
  // never when the player is unranked in the current season, and never over promotionProgression%.
  const uiCacheKey = `${UI_CACHE_KEY}${modeKey}_${username.toLowerCase()}`;
  const savedState = localStorage.getItem(uiCacheKey);
  let prevData = {};
  try {
    prevData = JSON.parse(savedState || '{}') || {};
  } catch {
    prevData = {};
  }

  const hasFreshHeaderElo = typeof data.headerElo === 'number' && data.headerElo > 0;
  const hasFreshHistoryElo = typeof today.currentElo === 'number' && today.currentElo > 0;
  const hasFreshElo = hasFreshHeaderElo || hasFreshHistoryElo;
  const hasFreshRank = Boolean(data.headerRank || today.rank);
  const hasPromotionProgression = Number.isFinite(data.promotionProgression);
  const isUnrankedInSeason = !hasFreshRank && !hasFreshElo && !hasPromotionProgression;
  const isSameDayCache = prevData.date === todayStr;
  const canUsePrevElo = isSameDayCache && !isUnrankedInSeason && !hasPromotionProgression;

  const currentElo = hasFreshHistoryElo
    ? today.currentElo
    : (canUsePrevElo ? (prevData.elo || 0) : 0);

  const isBareUnreal = typeof today.rank === 'string' && today.rank.trim().toLowerCase() === 'unreal';
  const hasSameDayUnrealPlacement = isSameDayCache && typeof prevData.rank === 'string' && prevData.rank.includes('#');
  const rank = isUnrankedInSeason
    ? 'Unranked'
    : (today.rank && (!isBareUnreal || !hasSameDayUnrealPlacement))
      ? today.rank
      : (hasSameDayUnrealPlacement ? prevData.rank : (today.rank || 'Unranked'));

  const nextRankInfo = data.nextRank;
  const leadRankInfo = data.leadRank;

  // --- UTC DATE ALIGNMENT (Fix for "Yesterday's Gain" appearing today) ---
  const topLabel = data.days[0]?.label || '';
  const isActualToday = Boolean(data.days[0]) && (
    topLabel.toLowerCase().includes('today') ||
    topLabel.includes(new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' }))
  );

  let dailyGainStr = String(today.netChange || '+0');
  // Normalize bare '0' to '+0': the string '0' is truthy so the fallback above never fires.
  // Without this, isPositive = false and the overlay falls into the gray else-branch.
  if (dailyGainStr === '0') dailyGainStr = '+0';

  // If the API top bucket is NOT today (UTC), force 0 gain display
  if (!isActualToday) {
    console.log(`[OBS Overlay] 🛡️ Day Mismatch: Top bucket matches are from [${data.days[0].label}]. Enforcing +0 for Today [${todayStr}].`);
    dailyGainStr = '+0';
  }

  const isNegative = dailyGainStr.includes('-');
  const isPositive = dailyGainStr.includes('+');

  let rankClass = resolveRankClass(rank);

  const rankNumMatch = rank.match(/#(\d+)/);
  const rankNumVal = rankNumMatch ? parseInt(rankNumMatch[1], 10) : null;
  if (rankNumVal !== null && rankNumVal <= 500 && ACTIVE_LAYOUT.startsWith('classic')) rankClass += ' rank-elite-500';

  // Resolve layout-specific crown colors
  let crownStroke = '#fbbf24'; // Default gold (Classic / Simplified)
  let crownFill = 'rgba(251, 191, 36, 0.15)';
  let crownGlow = 'rgba(251, 191, 36, 0.5)';

  if (ACTIVE_LAYOUT.startsWith('gokudera')) {
    crownStroke = '#ff3355'; // Storm neon red
    crownFill = 'rgba(255, 51, 85, 0.15)';
    crownGlow = 'rgba(255, 51, 85, 0.5)';
  } else if (ACTIVE_LAYOUT.startsWith('yamamoto')) {
    crownStroke = '#00f0ff'; // Rain neon cyan
    crownFill = 'rgba(0, 240, 255, 0.15)';
    crownGlow = 'rgba(0, 240, 255, 0.5)';
  } else if (ACTIVE_LAYOUT.startsWith('tsuna')) {
    crownStroke = '#ff9500'; // Sky flame orange/gold
    crownFill = 'rgba(255, 149, 0, 0.15)';
    crownGlow = 'rgba(255, 149, 0, 0.5)';
  } else if (ACTIVE_LAYOUT.startsWith('lambo')) {
    crownStroke = '#4ade80'; // Lightning neon green
    crownFill = 'rgba(74, 222, 128, 0.15)';
    crownGlow = 'rgba(74, 222, 128, 0.5)';
  } else if (ACTIVE_LAYOUT.startsWith('ryohei')) {
    crownStroke = '#facc15'; // Sun Flame lemon yellow
    crownFill = 'rgba(250, 204, 21, 0.16)';
    crownGlow = 'rgba(250, 204, 21, 0.6)';
  } else if (ACTIVE_LAYOUT.startsWith('mukuro')) {
    crownStroke = '#818cf8'; // Mist Flame indigo
    crownFill = 'rgba(129, 140, 248, 0.16)';
    crownGlow = 'rgba(129, 140, 248, 0.6)';
  } else if (ACTIVE_LAYOUT.startsWith('hibari')) {
    crownStroke = '#d897e2'; // Cloud Flame magenta-purple
    crownFill = 'rgba(216, 151, 226, 0.16)';
    crownGlow = 'rgba(185, 66, 202, 0.65)';
  } else if (isSeasonalTheme(ACTIVE_LAYOUT)) {
    crownStroke = '#fde68a';
    crownFill = '#f5d08a';
    crownGlow = 'rgba(245, 208, 138, 0.72)';
  }

  const mukuroCrownGem = ACTIVE_LAYOUT.startsWith('mukuro')
    ? '<circle cx="12" cy="14" r="1.7" fill="#dc2626" stroke="none"/>'
    : '';
  const iconShape = isSeasonalTheme(ACTIVE_LAYOUT)
    ? '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>'
    : `<path d="m2 4 3 12h14l3-12-6 7-4-7-4 7-6-7zm3 16h14"/>${mukuroCrownGem}`;
  const iconStrokeWidth = isSeasonalTheme(ACTIVE_LAYOUT) ? '1.6' : '2';

  // Special styling for Number 1
  const isNumberOne = /^#1\b/.test(rank);
  const crownSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="${crownFill}" stroke="${crownStroke}" stroke-width="${iconStrokeWidth}" stroke-linecap="round" stroke-linejoin="round" class="o-crown-svg" style="width: 1em; height: 1em; vertical-align: middle; filter: drop-shadow(0 0 5px ${crownGlow}); margin-right: 2px; display: inline-block;">${iconShape}</svg>`;
  const rankDisplay = isNumberOne ? `<span class="o-rank-icon">${crownSvg}</span> ${rank}` : rank;

  let gainHtml = '';
  if (isPositive) {
    gainHtml = `<div class="o-elo-daily">${dailyGainStr} <span>TODAY</span></div>`;
  } else if (isNegative) {
    gainHtml = `<div class="o-elo-daily negative">${dailyGainStr} <span>TODAY</span></div>`;
  } else {
    // FALLBACK: If API failed but we are in the same day, keep the cached gain
    const displayGain = (today.currentElo === 0 && canUsePrevElo && prevData.gain) ? prevData.gain : dailyGainStr;
    gainHtml = `<div class="o-elo-daily" style="color:#64748b; text-shadow:none;">${displayGain} <span>TODAY</span></div>`;
  }

  // --- RANKING FAIL-SAFE ---
  let currentRankHtml = '';
  if (nextRankInfo && nextRankInfo.eloNeeded > 0) {
    currentRankHtml = `<div class="o-next-rank"><strong>${nextRankInfo.eloNeeded}</strong> <span class="o-elo-small">ELO</span> <span class="o-label-to">to</span> <span class="o-next-rank-target">${nextRankInfo.targetRank}</span></div>`;
  } else if (leadRankInfo && isNumberOne) {
    currentRankHtml = `<div class="o-next-rank"><strong>${leadRankInfo.leadElo}</strong> <span class="o-elo-small">ELO</span> <span class="o-label-to">OVER</span> <span class="o-next-rank-target">${leadRankInfo.targetRank}</span></div>`;
  }

  // Determine which rank HTML to use (Fresh vs Cached)
  let lastRankHtml = currentRankHtml || (canUsePrevElo ? prevData.rankHtml : '');

  // All layouts use snapshotElo (ranked_stats.elo) — the real-time ELO snapshot.
  // rank and ELO must come from the same source (ranked_stats) so the viewer unit is
  // coherent. The gain (gainHtml) stays from match-history deltas and is a separate metric.
  const snapshotElo = hasFreshHeaderElo ? data.headerElo : currentElo;

  // All layouts use snapshotRank (ranked_stats.unreal_placement) — more real-time than
  // ranked_data.unreal_placement (per-match). Not overridden by LB cache on the server,
  // preserving the Oli API snapshot which updates faster than the 5-min LB cron.
  const snapshotRank = isUnrankedInSeason ? 'Unranked' : (data.headerRank || rank);

  // [V5.6] PERSISTENCE FAIL-SAFE: ONLY for real streaming environments (OBS/Streamlabs/TikTok)
  // This prevents 'localStorage pollution' when viewing overlays in a regular web browser.
  // Only persist when the server returned fresh ELO — never re-save hydrated prevData (prevents
  // cross-season/cross-day zombie state). Purge stale entries on season reset or progression-only state.
  if (EnvironmentService.isStreamingEnv()) {
    if (hasFreshElo && snapshotElo > 0) {
      localStorage.setItem(uiCacheKey, JSON.stringify({
        elo: snapshotElo,
        rank: snapshotRank,
        rankHtml: lastRankHtml,
        gain: dailyGainStr,
        date: todayStr,
        timestamp: Date.now()
      }));
    } else if (isUnrankedInSeason || hasPromotionProgression) {
      localStorage.removeItem(uiCacheKey);
    }
  }

  // --- SESSION START ELO SAVE ---
  // Save headerElo as session start baseline ONLY when:
  //   1. No matches today yet (entries empty — we are pre-first-match)
  //   2. No yesterday bucket with ranked matches (transformer handles delta via adjacency otherwise)
  //   3. Not already saved for today (never overwrite within the same UTC day)
  //   4. Only in streaming environments (no localStorage pollution in browser)
  if (EnvironmentService.isStreamingEnv()) {
    try {
      const noMatchesToday = !data.days[0]?.entries || data.days[0].entries.length === 0;
      const noYesterdayWithMatches = !(data.days[1]?.entries?.length > 0);
      const eloToSave = data.headerElo;
      const sessionTodayUtc = new Date().toISOString().split('T')[0];
      const sessionKey = getSessionEloKey(effectiveMode);
      const existingSession = localStorage.getItem(sessionKey);
      const alreadySavedToday = existingSession
        ? JSON.parse(existingSession)?.date === sessionTodayUtc
        : false;

      if (noMatchesToday && noYesterdayWithMatches && !alreadySavedToday && eloToSave) {
        localStorage.setItem(sessionKey, JSON.stringify({ date: sessionTodayUtc, elo: eloToSave }));
        console.log(`[OBS Overlay] 📌 Session Start ELO saved: ${eloToSave} (${sessionTodayUtc})`);
      }
    } catch {
      // localStorage unavailable — fail silently.
    }
  }

  const isElite500 = rankNumVal !== null && rankNumVal <= 500 && ACTIVE_LAYOUT.startsWith('classic');
  const payload = {
    rankDisplay,
    rankRaw: rank,
    crownSvg: isNumberOne ? crownSvg : '',
    rankClass,
    lastRankHtml,
    currentElo,
    gainHtml,
    isNumberOne,
    isElite500
  };

  const snapshotIsNumberOne = /^#1\b/.test(snapshotRank);
  const snapshotCrownSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="${crownFill}" stroke="${crownStroke}" stroke-width="${iconStrokeWidth}" stroke-linecap="round" stroke-linejoin="round" class="o-crown-svg" style="width: 1em; height: 1em; vertical-align: middle; filter: drop-shadow(0 0 5px ${crownGlow}); margin-right: 2px; display: inline-block;">${iconShape}</svg>`;
  const snapshotRankDisplay = snapshotIsNumberOne ? `<span class="o-rank-icon">${snapshotCrownSvg}</span> ${snapshotRank}` : snapshotRank;
  let snapshotRankClass = resolveRankClass(snapshotRank);

  const snapshotRankNumMatch = snapshotRank.match(/#(\d+)/);
  const snapshotRankNumVal = snapshotRankNumMatch ? parseInt(snapshotRankNumMatch[1], 10) : null;
  if (snapshotRankNumVal !== null && snapshotRankNumVal <= 500 && ACTIVE_LAYOUT.startsWith('classic')) snapshotRankClass += ' rank-elite-500';

  // eloNeeded must be recalculated with snapshotElo for all layouts.
  // The server computes nextRank.eloNeeded = targetElo - currentElo (match history).
  // When snapshotElo != currentElo, the displayed ELO and eloNeeded would diverge.
  let simplifiedLastRankHtml = lastRankHtml;
  if (nextRankInfo && nextRankInfo.targetElo && snapshotElo !== currentElo) {
    if (nextRankInfo.targetElo >= snapshotElo) {
      const adjustedEloNeeded = Math.max(1, nextRankInfo.targetElo - snapshotElo);
      simplifiedLastRankHtml = `<div class="o-next-rank"><strong>${adjustedEloNeeded}</strong> <span class="o-elo-small">ELO</span> <span class="o-label-to">to</span> <span class="o-next-rank-target">${nextRankInfo.targetRank}</span></div>`;
    } else {
      simplifiedLastRankHtml = '';
    }
  }

  const snapshotIsElite500 = snapshotRankNumVal !== null && snapshotRankNumVal <= 500 && ACTIVE_LAYOUT.startsWith('classic');
  // Suppress daily gain (+0 TODAY) when player has no tracked ELO (outside ~top 1000)
  const effectiveGainHtml = (!snapshotElo || snapshotElo === 0) ? '' : gainHtml;
  const simplifiedPayload = {
    ...payload,
    currentElo: snapshotElo,
    promotionProgression: data.promotionProgression ?? null,
    gainHtml: effectiveGainHtml,
    rankDisplay: snapshotRankDisplay,
    rankRaw: snapshotRank,
    crownSvg: snapshotIsNumberOne ? snapshotCrownSvg : '',
    rankClass: snapshotRankClass,
    isNumberOne: snapshotIsNumberOne,
    isElite500: snapshotIsElite500,
    lastRankHtml: simplifiedLastRankHtml
  };

  if (container) {
    // Systematic clean up of other layouts' timers/canvas
    if (!ACTIVE_LAYOUT.startsWith('gokudera')) {
      stopStormCanvas();
    }
    if (!ACTIVE_LAYOUT.startsWith('yamamoto')) {
      stopRainCanvas();
    }
    if (!ACTIVE_LAYOUT.startsWith('tsuna')) {
      stopAuroraCanvas();
      stopRankFlameCanvas();
    }
    if (!ACTIVE_LAYOUT.startsWith('lambo')) {
      stopLightningCanvas();
      stopRankElectricCanvas();
    }
    if (!ACTIVE_LAYOUT.startsWith('ryohei')) {
      stopRyoheiCanvas();
    }
    if (!ACTIVE_LAYOUT.startsWith('mukuro')) {
      stopMukuroCanvas();
    }
    if (!ACTIVE_LAYOUT.startsWith('hibari')) {
      stopHibariCanvas();
    }
    if (!ACTIVE_LAYOUT.startsWith('winterfest')) {
      stopWinterfestCanvas();
    }
    if (!ACTIVE_LAYOUT.startsWith('frostbite')) {
      stopFrostbiteCanvas();
    }
    if (!ACTIVE_LAYOUT.startsWith('giftbox')) {
      stopGiftboxCanvas();
    }
    if (!ACTIVE_LAYOUT.startsWith('xmas-night')) {
      stopXmasNightCanvas();
    }
    if (!ACTIVE_LAYOUT.startsWith('silent-night')) {
      stopSilentNightCanvas();
    }
    if (!ACTIVE_LAYOUT.startsWith('xmas-night') && !ACTIVE_LAYOUT.startsWith('silent-night')) {
      stopRankSnowCanvas();
    }

    if (ACTIVE_LAYOUT === 'classic-v') {
      renderClassicV(container, simplifiedPayload);
    } else if (ACTIVE_LAYOUT === 'simplified-h') {
      renderSimplifiedH(container, simplifiedPayload);
    } else if (ACTIVE_LAYOUT === 'simplified-v') {
      renderSimplifiedV(container, simplifiedPayload);
    } else if (ACTIVE_LAYOUT === 'yamamoto-h') {
      renderYamamotoH(container, simplifiedPayload);
    } else if (ACTIVE_LAYOUT === 'yamamoto-v') {
      renderYamamotoV(container, simplifiedPayload);
    } else if (ACTIVE_LAYOUT === 'gokudera-v') {
      renderGokuderaV(container, simplifiedPayload);
    } else if (ACTIVE_LAYOUT === 'gokudera-h') {
      renderGokuderaH(container, simplifiedPayload);
    } else if (ACTIVE_LAYOUT === 'tsuna-v') {
      renderTsunaV(container, simplifiedPayload);
    } else if (ACTIVE_LAYOUT === 'tsuna-h') {
      renderTsunaH(container, simplifiedPayload);
    } else if (ACTIVE_LAYOUT === 'lambo-v') {
      renderLamboV(container, simplifiedPayload);
    } else if (ACTIVE_LAYOUT === 'lambo-h') {
      renderLamboH(container, simplifiedPayload);
    } else if (ACTIVE_LAYOUT === 'ryohei-h') {
      renderRyoheiH(container, simplifiedPayload);
    } else if (ACTIVE_LAYOUT === 'ryohei-v') {
      renderRyoheiV(container, simplifiedPayload);
    } else if (ACTIVE_LAYOUT === 'mukuro-h') {
      renderMukuroH(container, simplifiedPayload);
    } else if (ACTIVE_LAYOUT === 'mukuro-v') {
      renderMukuroV(container, simplifiedPayload);
    } else if (ACTIVE_LAYOUT === 'hibari-h') {
      renderHibariH(container, simplifiedPayload);
    } else if (ACTIVE_LAYOUT === 'hibari-v') {
      renderHibariV(container, simplifiedPayload);
    } else if (ACTIVE_LAYOUT === 'winterfest-h') {
      renderWinterfestH(container, simplifiedPayload);
    } else if (ACTIVE_LAYOUT === 'winterfest-v') {
      renderWinterfestV(container, simplifiedPayload);
    } else if (ACTIVE_LAYOUT === 'frostbite-h') {
      renderFrostbiteH(container, simplifiedPayload);
    } else if (ACTIVE_LAYOUT === 'frostbite-v') {
      renderFrostbiteV(container, simplifiedPayload);
    } else if (ACTIVE_LAYOUT === 'giftbox-h') {
      renderGiftboxH(container, simplifiedPayload);
    } else if (ACTIVE_LAYOUT === 'giftbox-v') {
      renderGiftboxV(container, simplifiedPayload);
    } else if (ACTIVE_LAYOUT === 'xmas-night-h') {
      renderXmasNightH(container, simplifiedPayload);
    } else if (ACTIVE_LAYOUT === 'xmas-night-v') {
      renderXmasNightV(container, simplifiedPayload);
    } else if (ACTIVE_LAYOUT === 'silent-night-h') {
      renderSilentNightH(container, simplifiedPayload);
    } else if (ACTIVE_LAYOUT === 'silent-night-v') {
      renderSilentNightV(container, simplifiedPayload);
    } else {
      renderClassicH(container, simplifiedPayload);
    }
  }

  // Notify parent window (e.g. Dashboard live preview) that render completed
  if (typeof window !== 'undefined' && window.parent && window.parent !== window) {
    try {
      window.parent.postMessage({ type: 'NIKOV_OVERLAY_LOADED' }, '*');
    } catch {
      // Cross-origin or restricted context fallback
    }
  }
}

/**
 * Tries to restore the UI from the last known state to avoid 'Zero Jitter' on load.
 *
 * @returns {void}
 */
function restoreLastValidState() {
  // [V5.6] Only restore state in streaming environments
  if (!EnvironmentService.isStreamingEnv()) return;

  const search = window.NavigationService ? window.NavigationService.getSearch() : window.location.search;
  const urlParams = new URLSearchParams(search);
  const epicId = urlParams.get('id');
  if (!epicId) return;

  const modeKey = ACTIVE_MODE === 'reload' ? '_reload' : '';
  const saved = localStorage.getItem(`${UI_CACHE_KEY}${modeKey}_${epicId.toLowerCase()}`);
  if (saved) {
    try {
      const data = JSON.parse(saved);
      const todayStr = new Date().toISOString().split('T')[0];
      const isNewDay = data.date && data.date !== todayStr;

      if (isNewDay) {
        console.log(`[OBS Overlay] 🌅 New Day Detected (${todayStr}): Resetting Net Gain to +0 for the fresh start.`);
      }

      // Create a mock day object compatible with updateOverlay
      const mockData = {
        username: epicId,
        mode: ACTIVE_MODE,
        days: [{
          currentElo: data.elo,
          rank: data.rank,
          netChange: isNewDay ? '+0' : data.gain
        }]
      };
      updateOverlay(mockData);
    } catch (e) {
      console.warn('[OBS Overlay] Failed to restore state:', e.message);
    }
  }
}

// -- Robust Refresh Logic --
let lastFetchTime = 0;
let refreshTimeoutId = null;
let isRefreshing = false;

/**
 * The main recursive state machine for the overlay refresh cycle.
 * Handles OBS pauses, visibility changes, and jitter windows.
 *
 * @param {string} [trigger='scheduled_refresh'] - The internal event triggering this cycle.
 * @returns {Promise<void>}
 * @async
 */
async function runRefreshLoop(trigger = 'scheduled_refresh') {
  if (isRefreshing) return;
  isRefreshing = true;

  // urlParams is needed for the preview guard below — must be in this scope, not fetchOverlayData's
  const search = window.NavigationService ? window.NavigationService.getSearch() : window.location.search;
  const urlParams = new URLSearchParams(search);

  try {
    if (refreshTimeoutId) clearTimeout(refreshTimeoutId);

    // 🎬 OBS SMART PAUSE: Skip API call if recording but not streaming
    const streaming = await isStreamingActive();
    const isInitial = trigger === 'initial_overlay_load';

    // 🛰️ REMOTE TELEMETRY: Log only on actual state transitions to avoid flooding on OBS scene switches.
    // isInitial is intentionally excluded — page reloads on scene change would fire every time.
    if (streaming !== window._lastStreamState) {
      window._lastStreamState = streaming;
      EnvironmentService.sendRemoteLog('INFO', `Stream Status Update: ${streaming ? 'LIVE' : 'IDLE/RECORDING'}`, {
        trigger,
        isInitial,
        url: window.location.href
      });
    }

    // Force at least one sync on initial load to ensure overlay isn't empty, otherwise pause.
    if (!streaming && !isInitial) {
      console.log(`[OBS Overlay] 📹 Recording (not streaming) — Pausing API sync for 60s to save resources. [Trigger: ${trigger.toUpperCase()}]`);
      refreshTimeoutId = setTimeout(() => runRefreshLoop('smart_pause_check'), 60000); // Re-check in 60s
      return;
    }

    // 🛡️ REDUNDANCY GUARD: Avoid double-tapping on startup (Visibility Wake vs Initial Load)
    // Only applied in WEB environments to prevent redundant tabs from hammering Redis.
    // In STREAMING environments (OBS), we always want to process the wake/load to ensure freshness.
    const now = Date.now();
    const isAuto = trigger.includes('wake') || trigger.includes('initial');
    const isStreamingEnv = EnvironmentService.isStreamingEnv();

    if (isAuto && !isStreamingEnv && (now - lastFetchTime) < 5000) {
      console.log(`[OBS Overlay] 🛡️ Guard (Web): Ignoring redundant sync... [Trigger: ${trigger.toUpperCase()}]`);
      return;
    }

    // Proactive State Update: mark fetch time BEFORE starting
    lastFetchTime = now;

    console.log(`[OBS Overlay] 🛰️ Syncing data... [Trigger: ${trigger.toUpperCase()}]`);

    const cooldownOverride = await fetchOverlayData(trigger);

    // If fetchOverlayData returns null (Ghost Mode or Stop Trigger), we terminate the loop.
    if (cooldownOverride === null && trigger !== 'preview_snapshot') {
      console.log('[OBS Overlay] 🏁 Loop terminated (Refresh cycle stopped).');
      return;
    }

    if (urlParams.get('preview') === 'true') {
      return;
    }

    const nextInterval = cooldownOverride || getRandomInterval();
    console.log(`[OBS Overlay] Autorefresh scheduled in ${Math.round(nextInterval / 1000)}s... [Trigger: ${trigger.toUpperCase()}]`);

    // Explicit anonymous function to prevent environment from passing timeout ID as the first arg
    refreshTimeoutId = setTimeout(() => runRefreshLoop('scheduled_refresh'), nextInterval);
  } catch (e) {
    // Surface client-side errors to the server — critical for OBS/WebView where DevTools are inaccessible.
    // Without this, a ReferenceError or TypeError silently kills the loop with zero server-side evidence.
    EnvironmentService.sendRemoteLog('ERROR', `[runRefreshLoop] Unhandled: ${e.message}`, { trigger });
  } finally {
    isRefreshing = false;
  }
}

// Handle browser resuming from sleep/minimized state and canvas animation pauses
document.addEventListener('visibilitychange', () => {
  const container = getActiveLayoutContainer();

  if (document.hidden) {
    // Pause canvas loops immediately when tab is inactive to save CPU/GPU and prevent queue build-up
    stopStormCanvas();
    stopRainCanvas();
    stopAuroraCanvas();
    stopRankFlameCanvas();
    stopLightningCanvas();
    stopRankElectricCanvas();
    stopRyoheiCanvas();
    stopMukuroCanvas();
    stopHibariCanvas();
    stopWinterfestCanvas();
    stopFrostbiteCanvas();
    stopGiftboxCanvas();
    stopXmasNightCanvas();
    stopSilentNightCanvas();
    stopRankSnowCanvas();
  } else {
    // Resume canvas loops immediately if active layout is Gokudera/Yamamoto/Tsuna/Lambo
    if (container) {
      if (ACTIVE_LAYOUT.startsWith('gokudera')) {
        startStormCanvas(container);
      } else if (ACTIVE_LAYOUT.startsWith('yamamoto')) {
        startRainCanvas(container);
      } else if (ACTIVE_LAYOUT.startsWith('tsuna')) {
        startAuroraCanvas(container);
        if (container.querySelector('.o-rank-flame-canvas')) startRankFlameCanvas(container);
      } else if (ACTIVE_LAYOUT.startsWith('lambo')) {
        startLightningCanvas(container);
        if (container.querySelector('.o-rank-electric-canvas')) startRankElectricCanvas(container);
      } else if (ACTIVE_LAYOUT.startsWith('ryohei')) {
        startRyoheiCanvas(container);
      } else if (ACTIVE_LAYOUT.startsWith('mukuro')) {
        startMukuroCanvas(container);
      } else if (ACTIVE_LAYOUT.startsWith('hibari')) {
        startHibariCanvas(container);
      } else if (ACTIVE_LAYOUT.startsWith('winterfest')) {
        startWinterfestCanvas(container);
      } else if (ACTIVE_LAYOUT.startsWith('frostbite')) {
        startFrostbiteCanvas(container);
      } else if (ACTIVE_LAYOUT.startsWith('giftbox')) {
        startGiftboxCanvas(container);
      } else if (ACTIVE_LAYOUT.startsWith('xmas-night')) {
        startXmasNightCanvas(container);
        if (container.querySelector('.o-rank-snow-canvas')) startRankSnowCanvas(container);
      } else if (ACTIVE_LAYOUT.startsWith('silent-night')) {
        startSilentNightCanvas(container);
        if (container.querySelector('.o-rank-snow-canvas')) startRankSnowCanvas(container);
      }
    }

    // 🛡️ WEB/PREVIEW GUARD: Only poll in real streaming environments (OBS/Streamlabs/TikTok).
    // Web browser views and preview iframes are snapshot-only — no polling on wake.
    const search = window.NavigationService ? window.NavigationService.getSearch() : window.location.search;
    const urlParams = new URLSearchParams(search);
    const isPreview = urlParams.get('preview') === 'true';
    const isStreamingEnv = EnvironmentService.isStreamingEnv();
    if (isPreview || !isStreamingEnv || CURRENT_MIN_POLL === 0) return;

    const timeSinceLast = Date.now() - lastFetchTime;
    const currentMin = CURRENT_MIN_POLL ?? INTERNAL_SAFETY_FALLBACK;
    if (timeSinceLast > currentMin) {
      console.log('[OBS Overlay] Resuming: refreshing missed sync...');
      runRefreshLoop('visibility_wake');
    }
  }
});

// Start the loop and detect environment
document.addEventListener('DOMContentLoaded', () => {
  if (EnvironmentService.isBot()) {
    console.warn('[OBS Overlay] 🛑 Anti-Bot: Automated browser detected. Sync blocked.');
    return;
  }

  // Hide inactive layout wrappers to prevent phantom spacing in OBS Browser Source.
  document.querySelectorAll('.overlay-version-wrapper').forEach(wrapper => {
    const c = wrapper.querySelector('.overlay-container');
    if (c && c.id !== `overlay-${ACTIVE_LAYOUT}`) {
      wrapper.style.display = 'none';
    }
  });

  // 🛡️ Fail-Safe: Restore UI before the first poll
  restoreLastValidState();

  const isStreamingEnv = EnvironmentService.isStreamingEnv();

  if (!isStreamingEnv) {
    document.body.classList.add('is-web');
  }

  const urlParams = new URLSearchParams(window.location.search);
  const isPreview = urlParams.get('preview') === 'true';

  if (isPreview) {
    document.body.classList.add('is-preview');
  }

  // Analytics: Track overlay opening (one time)
  if (window.trackTrackerEvent) {
    window.trackTrackerEvent('overlay_open', {
      username: (urlParams.get('id') || 'unknown').toLowerCase(),
      platform: urlParams.get('platform') || 'unknown',
      is_preview: urlParams.get('preview') === 'true',
      trigger: 'initial_handshake'
    });
  }

  // JITTER: 1-5s initial delay on the very first load to ensure that multiple platforms
  // from the same player don't hit the server at the exact same millisecond,
  // allowing the Sticky Cache on the backend to pair them properly.
  // 🚀 Initial Handshake: Handled differently for Previews

  if (isPreview || !isStreamingEnv) {
    const reason = isPreview ? 'Preview Mode' : 'Web Browser';
    console.log(`[OBS Overlay] 🛰️ ${reason}: Single snapshot load. Polling disabled.`);
    fetchOverlayData(isPreview ? 'preview_snapshot' : 'web_view');
  } else {
    // Normal OBS/Streamlabs/TikTok loop with Smart Pause
    const initialJitter = Math.floor(Math.random() * 4000) + 1000; // 1-5s range
    console.log(`[OBS Overlay] Securing cache window: Waiting ${Math.round(initialJitter / 1000)}s before initial load...`);
    setTimeout(() => runRefreshLoop('initial_overlay_load'), initialJitter);
  }
});

// -- EXPOSURE BRIDGE (For Testing & Global Interop) --
window.fetchOverlayData = fetchOverlayData;
window.updateOverlay = updateOverlay;
window.runRefreshLoop = runRefreshLoop;
window.renderErrorState = renderErrorState;
window.renderSimplifiedH = renderSimplifiedH;
window.renderSimplifiedV = renderSimplifiedV;
window.renderYamamotoH = renderYamamotoH;
window.renderYamamotoV = renderYamamotoV;
window.renderTsunaH = renderTsunaH;
window.renderTsunaV = renderTsunaV;
window.renderLamboH = renderLamboH;
window.renderLamboV = renderLamboV;
window.renderRyoheiH = renderRyoheiH;
window.renderRyoheiV = renderRyoheiV;
window.renderMukuroH = renderMukuroH;
window.renderMukuroV = renderMukuroV;
window.renderHibariH = renderHibariH;
window.renderHibariV = renderHibariV;
window.startRyoheiCanvas = startRyoheiCanvas;
window.stopRyoheiCanvas = stopRyoheiCanvas;
window.startMukuroCanvas = startMukuroCanvas;
window.stopMukuroCanvas = stopMukuroCanvas;
window.startHibariCanvas = startHibariCanvas;
window.stopHibariCanvas = stopHibariCanvas;
window.startAuroraCanvas = startAuroraCanvas;
window.stopAuroraCanvas = stopAuroraCanvas;
window.startRankFlameCanvas = startRankFlameCanvas;
window.stopRankFlameCanvas = stopRankFlameCanvas;
window.startLightningCanvas = startLightningCanvas;
window.stopLightningCanvas = stopLightningCanvas;
window.startRankElectricCanvas = startRankElectricCanvas;
window.stopRankElectricCanvas = stopRankElectricCanvas;
window.renderWinterfestH = renderWinterfestH;
window.renderWinterfestV = renderWinterfestV;
window.renderFrostbiteH = renderFrostbiteH;
window.renderFrostbiteV = renderFrostbiteV;
window.renderGiftboxH = renderGiftboxH;
window.renderGiftboxV = renderGiftboxV;
window.renderXmasNightH = renderXmasNightH;
window.renderXmasNightV = renderXmasNightV;
window.startWinterfestCanvas = startWinterfestCanvas;
window.stopWinterfestCanvas = stopWinterfestCanvas;
window.startFrostbiteCanvas = startFrostbiteCanvas;
window.stopFrostbiteCanvas = stopFrostbiteCanvas;
window.startGiftboxCanvas = startGiftboxCanvas;
window.stopGiftboxCanvas = stopGiftboxCanvas;
window.startXmasNightCanvas = startXmasNightCanvas;
window.stopXmasNightCanvas = stopXmasNightCanvas;
window.renderSilentNightH = renderSilentNightH;
window.renderSilentNightV = renderSilentNightV;
window.startSilentNightCanvas = startSilentNightCanvas;
window.stopSilentNightCanvas = stopSilentNightCanvas;
window.startRankSnowCanvas = startRankSnowCanvas;
window.stopRankSnowCanvas = stopRankSnowCanvas;
window.getRandomInterval = getRandomInterval;
window.restoreLastValidState = restoreLastValidState;
window.isStreamingActive = isStreamingActive;
window.CURRENT_MIN_POLL = () => CURRENT_MIN_POLL;
window.CURRENT_MAX_POLL = () => CURRENT_MAX_POLL;
