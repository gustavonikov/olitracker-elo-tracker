/**
 * OBS Overlay Controller
 * Fetches player data with jittered intervals (28-35s) to provide real-time 
 * stream overlays while mimicking human request patterns.
 */

// Randomized Polling Intervals: 35s to 75s (Smooth & Stealthy for live streams)
const MIN_POLL = 35000;
const MAX_POLL = 75000;

function getRandomInterval() {
  return Math.floor(Math.random() * (MAX_POLL - MIN_POLL + 1)) + MIN_POLL;
}

async function fetchOverlayData() {
  const urlParams = new URLSearchParams(window.location.search);
  const username = urlParams.get('name');

  if (!username) {
    console.error('[OBS Overlay] ERROR: No username provided in URL. Use ?name=PLAYER');
    const errHtml = `<div style="color:white; font-family:var(--font-primary)">Please add ?name=USERNAME to the URL</div>`;
    const ind = document.getElementById('overlay-industrial');
    if (ind) {
      ind.innerHTML = errHtml;
      ind.classList.remove('hidden');
    }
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
  const containerInd = document.getElementById('overlay-industrial');
  const containerFloat = document.getElementById('overlay-floating');

  if (!data || !data.days || data.days.length === 0) return;

  const today = data.days[0];
  const rank = today.rank || 'Unreal';
  const currentElo = today.currentElo || 0;
  const nextRankInfo = data.nextRank;
  const leadRankInfo = data.leadRank;

  const dailyGainStr = today.netChange || '+0';
  const isNegative = dailyGainStr.includes('-');
  const isPositive = dailyGainStr.includes('+');

  let rankClass = 'rank-unreal';
  const rankLower = rank.toLowerCase();
  if (rankLower.includes('champion')) rankClass = 'rank-champion';
  else if (rankLower.includes('elite')) rankClass = 'rank-elite';
  else if (rankLower.includes('diamond')) rankClass = 'rank-diamond';
  else if (rankLower.includes('platinum')) rankClass = 'rank-platinum';

  // Special styling for Number 1
  const isNumberOne = rank.includes('#1 ') || rank.endsWith('#1');
  const rankDisplay = isNumberOne ? `👑 ${rank}` : rank;

  let gainHtml = '';
  if (isPositive) {
    gainHtml = `<div class="o-elo-daily">${dailyGainStr} <span>TODAY</span></div>`;
  } else if (isNegative) {
    gainHtml = `<div class="o-elo-daily negative">${dailyGainStr} <span>TODAY</span></div>`;
  } else {
    gainHtml = `<div class="o-elo-daily" style="color:#64748b; text-shadow:none;">+0 <span>TODAY</span></div>`;
  }

  let nextRankHtml = '';
  if (nextRankInfo && nextRankInfo.eloNeeded > 0) {
    nextRankHtml = `<div class="o-next-rank"><strong>${nextRankInfo.eloNeeded}</strong> <span class="o-elo-small">ELO</span> <span class="o-label-to">to</span> <span class="o-next-rank-target">${nextRankInfo.targetRank}</span></div>`;
  } else if (leadRankInfo && isNumberOne) {
    // If No. 1, show lead over No. 2
    nextRankHtml = `<div class="o-next-rank"><strong>${leadRankInfo.leadElo}</strong> <span class="o-elo-small">ELO</span> <span class="o-label-to">lead over</span> <span class="o-next-rank-target">${leadRankInfo.targetRank}</span></div>`;
  }

  const contentInd = `
    <div class="overlay-section left">
      <div class="o-rank-badge ${rankClass}">${rankDisplay}</div>
      ${nextRankHtml}
    </div>
    
    <div class="o-divider"></div>
    
    <div class="overlay-section right">
      <div class="o-elo-main">${currentElo} ELO</div>
      ${gainHtml}
    </div>
  `;

  const contentFloat = `
    <div class="overlay-section left">
      <div class="o-rank-badge ${rankClass}">${rankDisplay}</div>
      ${nextRankHtml}
    </div>
    
    <div class="overlay-section right">
      <div class="o-elo-main">${currentElo} ELO</div>
      ${gainHtml}
    </div>
  `;

  // Update BOTH containers
  if (containerInd) containerInd.innerHTML = contentInd;
  if (containerFloat) containerFloat.innerHTML = contentFloat;

  // Reveal smoothly
  if (containerInd) containerInd.classList.remove('hidden');
  if (containerFloat) containerFloat.classList.remove('hidden');
}

// -- Robust Refresh Logic --
let lastFetchTime = 0;
let refreshTimeoutId = null;

async function runRefreshLoop() {
  if (refreshTimeoutId) clearTimeout(refreshTimeoutId);

  const urlParams = new URLSearchParams(window.location.search);

  await fetchOverlayData();
  lastFetchTime = Date.now();

  if (urlParams.get('preview') === 'true') {
    console.log('[OBS Overlay] Static Preview Mode: one-time fetch complete.');
    return;
  }

  const nextInterval = getRandomInterval();
  console.log(`[OBS Overlay] Autorefresh scheduled in ${Math.round(nextInterval / 1000)}s...`);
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

// Start the loop and detect environment
window.addEventListener('DOMContentLoaded', () => {
  // If we are NOT in OBS, add the 'is-web' class for the dark background/grid
  if (!window.obsstudio) {
    document.body.classList.add('is-web');
  }
  runRefreshLoop();
});
