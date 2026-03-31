/**
 * OBS Overlay Controller
 * Fetches player data with jittered intervals (28-35s) to provide real-time 
 * stream overlays while mimicking human request patterns.
 */

// Randomized Polling Intervals: 28s to 35s to look more human/less bot
const MIN_POLL = 28000;
const MAX_POLL = 35000;

function getRandomInterval() {
  return Math.floor(Math.random() * (MAX_POLL - MIN_POLL + 1)) + MIN_POLL;
}

async function fetchOverlayData() {
  const urlParams = new URLSearchParams(window.location.search);
  const username = urlParams.get('name');
  
  if (!username) {
    console.error('[OBS Overlay] ERROR: No username provided in URL. Use ?name=PLAYER');
    document.getElementById('overlay-container').innerHTML = `<div style="color:white; font-family:var(--font-primary)">Please add ?name=USERNAME to the URL</div>`;
    document.getElementById('overlay-container').classList.remove('hidden');
    return;
  }

  try {
    const response = await fetch(`/api/elo/${encodeURIComponent(username)}?source=overlay`);
    if (!response.ok) throw new Error('Failed to fetch player data');
    
    const data = await response.json();
    updateOverlay(data);
  } catch (error) {
    console.error('[OBS Overlay] Fetch error:', error);
  }
}

function updateOverlay(data) {
  const container = document.getElementById('overlay-container');
  if (!data || !data.days || data.days.length === 0) return;

  const today = data.days[0];
  const rank = today.rank || 'Unreal'; 
  const currentElo = today.currentElo || 0;
  const nextRankInfo = data.nextRank;

  // Use the authoritative Net Change from the server (Dashboard matches)
  const dailyGainStr = today.netChange || '+0';
  const isNegative = dailyGainStr.includes('-');
  const isPositive = dailyGainStr.includes('+');
  const isNeutral = !isNegative && !isPositive;

  // Format CSS Core Rank Colors
  let rankClass = 'rank-unreal';
  const rankLower = rank.toLowerCase();
  if (rankLower.includes('champion')) rankClass = 'rank-champion';
  else if (rankLower.includes('elite')) rankClass = 'rank-elite';
  else if (rankLower.includes('diamond')) rankClass = 'rank-diamond';
  else if (rankLower.includes('platinum')) rankClass = 'rank-platinum';

  // Format Gain Badge (Simplified)
  let gainHtml = '';
  if (isPositive) {
    gainHtml = `<div class="o-elo-daily">${dailyGainStr} <span>TODAY</span></div>`;
  } else if (isNegative) {
    gainHtml = `<div class="o-elo-daily negative">${dailyGainStr} <span>TODAY</span></div>`;
  } else {
    gainHtml = `<div class="o-elo-daily" style="color:#64748b; text-shadow:none;">+0 <span>TODAY</span></div>`;
  }

  // Format Next Rank Label
  let nextRankHtml = '';
  if (nextRankInfo && nextRankInfo.eloNeeded > 0) {
    nextRankHtml = `<div class="o-next-rank"><strong>${nextRankInfo.eloNeeded}</strong> <span class="o-elo-small">ELO</span> <span class="o-label-to">to</span> <span class="o-next-rank-target">${nextRankInfo.targetRank}</span></div>`;
  }

  // Inject (New Column-based Layout)
  container.innerHTML = `
    <div class="overlay-section left">
      <div class="o-rank-badge ${rankClass}">${rank}</div>
      ${nextRankHtml}
    </div>
    
    <div class="o-divider"></div>
    
    <div class="overlay-section right">
      <div class="o-elo-main">${currentElo} ELO</div>
      ${gainHtml}
    </div>
  `;

  // Reveal smoothly
  container.classList.remove('hidden');
}

// -- Robust Refresh Logic --
let lastFetchTime = 0;
let refreshTimeoutId = null;

async function runRefreshLoop() {
  if (refreshTimeoutId) clearTimeout(refreshTimeoutId);
  
  await fetchOverlayData();
  lastFetchTime = Date.now();
  
  // PREVIEW PROTECTION: If in preview mode, don't start the auto-refresh loop
  const urlParams = new URLSearchParams(window.location.search);
  if (urlParams.get('preview') === 'true') {
    console.log('[OBS Overlay] Static Preview Mode: one-time fetch complete.');
    return; 
  }
  
  // Schedule next run with a RANDOM jittered interval
  const nextInterval = getRandomInterval();
  console.log(`[OBS Overlay] Autorefresh scheduled in ${Math.round(nextInterval/1000)}s...`);
  refreshTimeoutId = setTimeout(runRefreshLoop, nextInterval);
}

// Handle browser resuming from sleep/minimized state
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    const timeSinceLast = Date.now() - lastFetchTime;
    // Use the lower bound to check if we're stale
    if (timeSinceLast > MIN_POLL) {
      console.log('[OBS Overlay] Resuming: refreshing missed sync...');
      runRefreshLoop();
    }
  }
});

// Start the loop
window.addEventListener('DOMContentLoaded', () => {
  runRefreshLoop();
});
