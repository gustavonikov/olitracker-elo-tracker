/**
 * UI components and rendering logic for Nikov Tracker.
 */

// Constants
const MAX_COMPARE_PLAYERS = 5;
const MIN_COMPARE_PLAYERS = 2;
export { MAX_COMPARE_PLAYERS, MIN_COMPARE_PLAYERS };

// Chart instance (shared)
let eloChart = null;

/**
 * Sets the result area to loading state.
 */
export function setLoading() {
  const area = document.getElementById('result-area');
  const chartSection = document.getElementById('chart-section');
  const updatedAtBadge = document.getElementById('refresh-badge');
  
  if (chartSection) chartSection.style.display = 'none';
  if (updatedAtBadge) updatedAtBadge.classList.remove('visible');
  if (area) {
    area.innerHTML = `
      <div class="loading-wrap">
        <div class="spinner"></div>
        <p class="loading-text">Syncing session logs…</p>
      </div>`;
  }
}

/**
 * Sets the result area to error state.
 * @param {string} msg - The error message to display.
 */
export function setError(msg) {
  const area = document.getElementById('result-area');
  const chartSection = document.getElementById('chart-section');
  const updatedAtBadge = document.getElementById('refresh-badge');
  
  if (chartSection) chartSection.style.display = 'none';
  if (updatedAtBadge) updatedAtBadge.classList.remove('visible');
  if (area) {
    area.innerHTML = `
      <div class="error-card">
        <div class="error-icon">⚠️</div>
        <div class="error-title">Sync Interrupted</div>
        <div class="error-msg">${msg}</div>
      </div>`;
  }
}

/**
 * Updates the visibility of the clear button and search tip.
 */
export function updateClearBtn() {
  const input = document.getElementById('username-input');
  const clearBtn = document.getElementById('clear-input-btn');
  const searchTip = document.getElementById('search-tip');
  
  if (!input || !clearBtn) return;
  
  clearBtn.style.display = input.value ? 'flex' : 'none';
  if (searchTip) {
    if (input.value) {
      searchTip.classList.add('hidden');
    } else {
      searchTip.classList.remove('hidden');
    }
  }
}

/**
 * Clears the main username input.
 */
export function clearInput() {
  const input = document.getElementById('username-input');
  const updatedAtBadge = document.getElementById('refresh-badge');
  if (!input) return;
  
  input.value = '';
  updateClearBtn();
  if (updatedAtBadge) updatedAtBadge.classList.remove('visible');
  input.focus();
}

/**
 * Shows the last refresh time in the badge.
 * @param {string} currentTab - The active tab ID.
 */
export function showRefreshedAt(currentTab) {
  const updatedAtBadge = document.getElementById('refresh-badge');
  if (!updatedAtBadge || currentTab !== 'lookup') return;
  const now = new Date();
  const hhmm = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const timeEl = updatedAtBadge.querySelector('.refresh-time');
  if (timeEl) timeEl.textContent = `updated at ${hhmm}`;
  updatedAtBadge.classList.add('visible');
}

/**
 * Generates the HTML for a single day result card.
 * @param {Object} day - Day data object.
 * @param {string} username - Player username.
 * @param {string} url - Oli Tracker profile URL.
 * @param {boolean} showName - Whether to show the player header.
 * @returns {string} HTML string for the card.
 */
export function buildDayCard(day, username, url, showName) {
  const net = String(day.netChange);
  const netNum = parseInt(net, 10);
  const isPositive = netNum > 0;
  const isNegative = netNum < 0;
  const cls = isPositive ? 'positive' : isNegative ? 'negative' : 'neutral';

  let matchesProcessed = 0;
  const chipsHtml = day.entries.map(e => {
    const parts = e.split('|');
    const header = parts[0] || '';
    const kills = parts[1] || '';
    const outlived = parts[2] || '';
    const type = parts[3] || '';

    const isGrouped = header.startsWith('×');
    const colonIdx = header.indexOf(':');
    const hasElo = colonIdx >= 0;

    let matchStatusText = '';
    let statusColor = 'var(--muted)';
    let statusIcon = '';

    const typeLower = type.toLowerCase();
    if (typeLower.includes('victory') || type === 'win') {
      matchStatusText = typeLower.includes('victory') ? type : 'Victory Royale';
      statusColor = '#fde68a';
      statusIcon = '🏆 ';
    } else if (typeLower.includes('top') || type === 'top') {
      matchStatusText = typeLower.includes('top') ? type : 'Top Placement';
      statusColor = '#cbd5e1';
      statusIcon = '✨ ';
    } else if (typeLower.includes('defeat') || type === 'loss') {
      matchStatusText = typeLower.includes('defeat') ? type : 'Defeat';
      statusColor = '#ef4444';
      statusIcon = '😞 ';
    }

    const buildStatsHtml = () => {
      if (!kills && !outlived) return '';
      return `<div style='margin-top:8px; padding-top:8px; border-top:1px solid rgba(255,255,255,0.1); display:flex; gap:12px; align-items:center;'>
        ${kills ? `<span>💀 ${kills} Kills</span>` : ''}
        ${kills && outlived ? `<span style='opacity: 0.3;'>|</span>` : ''}
        ${outlived ? `<span>👥 ${outlived} Outlived</span>` : ''}
      </div>`;
    };

    const statsSnippet = buildStatsHtml();

    if (isGrouped) {
      const firstSep = hasElo ? colonIdx : header.length;
      const countPart = header.slice(0, firstSep);
      const n = countPart.slice(1);
      const countNum = parseInt(n, 10);
      const isMulti = countNum > 1;
      const eloPart = hasElo ? header.slice(colonIdx + 1) : null;
      
      const matchIndexEnd = day.totalMatches - matchesProcessed;
      const matchIndexStart = matchIndexEnd - countNum + 1;
      matchesProcessed += countNum;

      const indexLabel = isMulti 
        ? `${countNum} Matches Grouped (#${matchIndexStart}-${matchIndexEnd})` 
        : `Match #${matchIndexEnd}`;
      let tooltipHtml = `<div style='margin-bottom:6px; font-weight:700;'>${indexLabel}</div>`;
      
      if (type && type !== 'grouped') {
        tooltipHtml += `<div style='color:${statusColor}; font-weight:600; font-size:0.8rem; margin-bottom:4px;'>${statusIcon}${matchStatusText}</div>`;
      }
      tooltipHtml += `<div style='color:var(--muted)'>${eloPart ? `${eloPart} ELO total` : 'ELO data unknown'}${statsSnippet}</div>`;

      if (!isMulti) {
        return `<span class="chip chip-neu" data-tooltip="${tooltipHtml.replace(/"/g, '&quot;')}">${escapeHtml(eloPart || '??')}</span>`;
      }

      const numPart = parseInt(eloPart || '0', 10);
      const glowColor = numPart > 0 ? 'rgba(74, 222, 128, 0.3)' : numPart < 0 ? 'rgba(248, 113, 113, 0.3)' : 'rgba(148, 163, 184, 0.2)';
      const colorClass = numPart > 0 ? 'chip-pos' : numPart < 0 ? 'chip-neg' : 'chip-neu';
      
      return `
        <span class="chip chip-grouped ${colorClass}" 
               style="box-shadow: 0 0 12px ${glowColor}; border-style: dashed !important;" 
               data-tooltip="${tooltipHtml.replace(/"/g, '&quot;')}">
          <span class="cycler-elo">${escapeHtml(eloPart || '??')}</span>
          <span class="cycler-count">×${n}</span>
        </span>`;
    } else {
      matchesProcessed += 1;
      const eloRaw = header;
      const num = parseInt(eloRaw, 10);
      const chipCls = (eloRaw && num > 0) ? 'chip-pos' : (eloRaw && num < 0) ? 'chip-neg' : 'chip-neu';
      const matchIndex = day.totalMatches - (matchesProcessed - 1);
      
      let tooltipHtml = `<div style='margin-bottom:6px; font-weight:700;'>Match #${matchIndex}</div>`;
      if (type) {
        tooltipHtml += `<div style='color:${statusColor}; font-weight:600; font-size:0.8rem; margin-bottom:4px;'>${statusIcon}${matchStatusText}</div>`;
      }
      tooltipHtml += `<div style='color:var(--muted)'>${eloRaw ? `${eloRaw} ELO change` : 'ELO not tracked'}${statsSnippet}</div>`;

      return `<span class="chip ${chipCls}" data-tooltip="${tooltipHtml.replace(/"/g, '&quot;')}">${escapeHtml(eloRaw)}</span>`;
    }
  }).join('');

  const matchCount = day.totalMatches ?? day.entries.length;
  const displayNet = escapeHtml(net);
  const estimatedNote = day.netIsEstimated
    ? `<span class="estimated-note" data-tooltip="Session started with grouped matches — variation for the initial block is estimated based on the first recorded match.">*</span>`
    : '';

  const isFav = getFavorites().includes(username);
  const resetDate = new Date();
  resetDate.setUTCHours(0, 0, 0, 0);
  const localResetTime = resetDate.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const utcNote = `Oli Tracker resets the tracking day at 00:00 UTC (approx. ${localResetTime} your time). This is why late-night matches may appear in a new block.`;

  const sessionNotice = !showName 
    ? `<div class="session-notice" style="font-size:0.72rem; color:var(--muted); margin-top:16px; text-align:center; opacity:0.8; line-height:1.4;">
         <strong style="color:var(--accent2); text-transform:uppercase; font-size:0.65rem; letter-spacing:0.05em;">Notice:</strong> Older session data is <strong>temporary</strong>. Access to these earlier matches depends on each profile's Oli Tracker history, which may not be available for all players or once today's match logs cycle out older records.
       </div>`
    : '';

  return `
    <div class="result-card" data-net="${day.netChange}">
      ${showName ? `<div class="result-player">
        <div class="result-player-header">
          <button class="fav-btn ${isFav ? 'active' : ''}" data-name="${escapeHtml(username)}" onclick="window.toggleFavorite('${escapeHtml(username)}')" title="Favorite player">
            ${isFav ? '★' : '☆'}
          </button>
          <div class="result-player-name">${escapeHtml(username)}</div>
          ${day.rank ? `<div class="result-rank">${escapeHtml(day.rank)}</div>` : ''}
        </div>
        <a class="source-link" style="margin-top: 4px; justify-content: center;" href="${escapeHtml(url)}" target="_blank" rel="noopener">
          🔗 View full stats on Oli Tracker
        </a>
      </div>
      <div class="divider"></div>` : ''}
      <div class="elo-section">
        <div class="elo-label">
          Net ELO — ${escapeHtml(day.label)}
          <span class="info-icon" data-tooltip="${utcNote}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="10"></circle>
              <line x1="12" y1="16" x2="12" y2="12"></line>
              <line x1="12" y1="8" x2="12.01" y2="8"></line>
            </svg>
          </span>
        </div>
        <div class="elo-change ${cls}">${displayNet}${estimatedNote}</div>
        ${(day.currentElo || day.winRate) ? `<div class="elo-total">
          ${day.currentElo ? `Current: <strong>${escapeHtml(String(day.currentElo))} ELO</strong>` : ''}
          ${(day.currentElo && day.winRate) ? '<span style="margin: 0 6px; opacity: 0.4;">|</span>' : ''}
          ${day.winRate ? `Win Rate: <strong>${escapeHtml(day.winRate)}</strong>${day.wins != null ? ` <span style="opacity: 0.7; font-weight: 600; font-size: 0.9em; margin-left: 4px;">(${day.wins})</span>` : ''}` : ''}
          ${(day.totalKills != null) ? `
            <span style="margin: 0 6px; opacity: 0.4;">|</span>
            Kills: <strong>${day.totalKills}</strong> <span style="opacity: 0.7; font-weight: 600; font-size: 0.9em; margin-left: 4px;">(avg: ${day.avgKills})</span>
          ` : ''}
          <span style="margin: 0 6px; opacity: 0.4;">|</span>
          Matches: <strong>${matchCount}</strong>
        </div>` : ''}
      </div>
      <div class="breakdown">
        <div class="breakdown-label">${day.entries.length} tracked segments</div>
        <div class="chips">
          ${chipsHtml || `<div style="grid-column: 1 / -1; text-align: center; padding: 10px; color: var(--muted); font-size: 0.8rem; font-style: italic; opacity: 0.6;">No matches recorded yet.</div>`}
        </div>
      </div>
      ${sessionNotice}
    </div>`;
}

/**
 * Renders the ELO evolution chart.
 * @param {Object[]} history - Progression data points.
 */
export function renderChart(history) {
  const chartSection = document.getElementById('chart-section');
  if (!history || history.length < 2) {
    if (chartSection) chartSection.style.display = 'none';
    return;
  }

  if (chartSection) chartSection.style.display = 'block';

  const startLabel = history[0].label.split(' • ')[0];
  const endLabel = history[history.length - 1].label.split(' • ')[0];
  const dateRange = (startLabel === endLabel) ? startLabel : `${startLabel} - ${endLabel}`;
  const titleEl = document.querySelector('.chart-title');
  if (titleEl) titleEl.textContent = `ELO Evolution • ${dateRange}`;

  const canvas = document.getElementById('elo-chart');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  
  if (eloChart) eloChart.destroy();

  const gradient = ctx.createLinearGradient(0, 0, 0, 300);
  gradient.addColorStop(0, 'rgba(168, 85, 247, 0.25)');
  gradient.addColorStop(1, 'rgba(168, 85, 247, 0)');

  const chartData = [
    { x: 0, y: history[0].elo, label: 'Session Start', kills: 0, delta: 0 }
  ];
  
  history.forEach(h => {
    chartData.push({
      x: h.matchCount || 0,
      y: h.elo,
      label: h.label,
      kills: h.kills,
      delta: h.delta
    });
  });

  const maxMatch = chartData[chartData.length - 1].x;

  eloChart = new Chart(ctx, {
    type: 'line',
    plugins: [{
      id: 'customAnnotations',
      afterDraw: (chart) => {
        const { ctx, scales: { y } } = chart;
        ctx.save();
        if (chart.tooltip?._active?.length) {
          const activePoint = chart.tooltip._active[0];
          const xPos = activePoint.element.x;
          ctx.beginPath();
          ctx.setLineDash([5, 5]);
          ctx.moveTo(xPos, y.top);
          ctx.lineTo(xPos, y.bottom);
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = 'rgba(168, 85, 247, 0.3)';
          ctx.stroke();
          ctx.restore();
        }
      }
    }],
    data: {
      datasets: [{
        label: ' ELO Evolution',
        data: chartData,
        borderColor: '#a855f7',
        borderWidth: 3.5,
        backgroundColor: gradient,
        fill: true,
        tension: 0.35,
        pointBackgroundColor: '#a855f7',
        pointBorderColor: '#fff',
        pointBorderWidth: 1.5,
        pointRadius: 0,
        pointHoverRadius: 6,
        pointHitRadius: 15
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'nearest', intersect: false, axis: 'x' },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: 'rgba(17, 24, 39, 0.95)',
          borderColor: 'rgba(168, 85, 247, 0.4)',
          borderWidth: 1,
          padding: 12,
          usePointStyle: true,
          titleFont: { family: 'Outfit', size: 13, weight: 700 },
          bodyFont: { family: 'Outfit', size: 12 },
          callbacks: {
            title: (items) => {
              const p = items[0].raw;
              const datePart = (p.label && p.label.includes(' • ')) ? p.label.split(' • ')[0] : '';
              if (p.delta > 1) {
                const start = p.x - p.delta + 1;
                return `${datePart} • Matches #${start} - #${p.x}`;
              }
              return p.x === 0 ? 'Session Start' : `${datePart} • Match #${p.x}`;
            },
            label: (context) => {
              const item = context.raw;
              let statLabel = `ELO: ${context.parsed.y.toLocaleString()}`;
              if (item.kills != null && item.kills > 0) {
                statLabel += ` • Kills: ${item.kills}`;
              }
              return statLabel;
            }
          }
        }
      },
      scales: {
        y: { 
            title: { display: true, text: 'ELO Score', color: '#64748b', font: { family: 'Outfit', size: 10, weight: 600 } },
            grid: { color: 'rgba(255, 255, 255, 0.05)' }, 
            ticks: { color: '#94a3b8' } 
        },
        x: { 
            type: 'linear',
            max: maxMatch,
            title: { display: true, text: 'Cumulative Matches', color: '#64748b', font: { family: 'Outfit', size: 10, weight: 600 } },
            grid: { display: false }, 
            ticks: { 
              color: '#94a3b8',
              stepSize: 5,
              precision: 0,
              callback: function(v) { return (v % 5 === 0) ? v : null; }
            } 
        }
      }
    }
  });
}

/**
 * Renders the lookup results in the UI.
 * @param {Object} data - Player data object from API.
 * @param {string} currentTab - The active tab ID.
 */
export function setResult(data, currentTab) {
  if (currentTab !== 'lookup') return;
  const area = document.getElementById('result-area');
  const chartSection = document.getElementById('chart-section');
  const updatedAtBadge = document.getElementById('refresh-badge');
  
  if (!data.days || data.days.length === 0) {
    if (chartSection) chartSection.style.display = 'none';
    if (updatedAtBadge) updatedAtBadge.classList.remove('visible');
    if (area) {
      area.innerHTML = `
        <div class="no-data-card">
          <div class="no-data-icon">📭</div>
          <div class="no-data-title">${escapeHtml(data.username)}</div>
          <div class="no-data-msg">${data.message || 'No ELO change data available.'}</div>
        </div>`;
    }
    return;
  }

  const targetDay = new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });
  let displayDays = [...data.days];
  
  if (displayDays.length > 0 && displayDays[0].label !== targetDay) {
    displayDays.unshift({
      label: targetDay,
      netChange: "0",
      entries: [],
      totalMatches: 0,
      currentElo: data.days[0].currentElo,
      rank: data.days[0].rank,
      winRate: "0%",
      wins: 0,
      totalKills: 0,
      avgKills: "0.00"
    });
  }

  const cards = displayDays.map((day, i) =>
    buildDayCard(day, data.username, data.url, i === 0)
  ).join('');

  if (area) {
    area.innerHTML = `<div class="days-wrapper">${cards}</div>`;
    showRefreshedAt(currentTab);
    renderChart(data.progression);
  }
}

/**
 * Updates the search dropdown suggestions.
 * @param {HTMLElement} targetInput - The input element triggering the dropdown.
 * @param {string[]} topUnrealPlayers - Array of top player names for badges.
 */
export function updateDropdown(targetInput, topUnrealPlayers = []) {
  const dropdown = document.getElementById('search-dropdown');
  if (!dropdown || !targetInput) return;

  const filter = targetInput.value;
  const val = filter.toLowerCase();
  
  const getBadgeUI = (name) => {
    const idx = topUnrealPlayers.indexOf(name);
    if (idx === -1) return { html: '' };
    const badgeStyles = {
      0: { color: '#fbbf24', bg: 'rgba(251, 191, 36, 0.1)', border: 'rgba(251, 191, 36, 0.3)', text: 'RANK 1' },
      1: { color: '#38bdf8', bg: 'rgba(56, 189, 248, 0.1)', border: 'rgba(56, 189, 248, 0.3)', text: 'RANK 2' },
      2: { color: '#f97316', bg: 'rgba(249, 115, 22, 0.1)', border: 'rgba(249, 115, 22, 0.3)', text: 'RANK 3' }
    };
    
    if (badgeStyles[idx]) {
      const s = badgeStyles[idx];
      return { html: `<div style="font-size: 0.6rem; color: ${s.color}; background: ${s.bg}; border: 1px solid ${s.border}; padding: 1px 4px; border-radius: 4px; margin-left: 8px; font-weight: 800; opacity: 1; letter-spacing: 0.05em;">${s.text}</div>` };
    }
    if (idx < 5) return { html: `<div style="font-size: 0.6rem; color: #fb7185; background: rgba(251, 113, 133, 0.1); border: 1px solid rgba(251, 113, 133, 0.3); padding: 1px 4px; border-radius: 4px; margin-left: 8px; font-weight: 700;">TOP 5</div>` };
    if (idx < 10) return { html: `<div style="font-size: 0.6rem; color: #e2e8f0; background: rgba(226, 232, 240, 0.1); border: 1px solid rgba(226, 232, 240, 0.3); padding: 1px 4px; border-radius: 4px; margin-left: 8px; font-weight: 700;">TOP 10</div>` };
    if (idx < 25) return { html: `<div style="font-size: 0.6rem; color: var(--muted); background: rgba(100, 116, 139, 0.1); border: 1px solid rgba(100, 116, 139, 0.2); padding: 1px 4px; border-radius: 4px; margin-left: 8px; font-weight: 600;">TOP 25</div>` };
    return { html: '' };
  };

  const favs = getFavorites().filter(f => f.toLowerCase().includes(val));
  const history = getHistory().filter(h => h.toLowerCase().includes(val) && !favs.includes(h));
  const top100 = topUnrealPlayers.filter(p => 
    p.toLowerCase().includes(val) && !favs.includes(p) && !history.includes(p)
  ).slice(0, 8);

  if (favs.length === 0 && history.length === 0 && top100.length === 0) {
    dropdown.style.display = 'none';
    return;
  }

  if (dropdown.parentNode !== targetInput.parentNode) {
    targetInput.parentNode.appendChild(dropdown);
  }

  let html = '';
  if (favs.length > 0) {
    html += `<div class="dropdown-section-title"><span><span class="dropdown-section-icon" style="color:#fbbf24">★</span> FAVORITES</span></div>`;
    favs.forEach(f => {
      const badge = getBadgeUI(f);
      html += `<div class="dropdown-item" onmousedown="window.applySuggestion('${escapeHtml(f)}')">
        <span class="dropdown-icon dropdown-icon-star" style="color:#fbbf24">★</span>
        <span style="flex: 1">${escapeHtml(f)}</span>
        ${badge.html}
        <button class="dropdown-item-remove" onmousedown="event.stopPropagation(); event.preventDefault(); window.removeFromFavorites('${escapeHtml(f)}')" title="Remove from favorites">&times;</button>
      </div>`;
    });
  }

  if (history.length > 0) {
    html += `<div class="dropdown-section-title">
      <span><span class="dropdown-section-icon">🕒</span> RECENT SEARCHES</span>
      <button class="dropdown-clear-btn" onmousedown="event.stopPropagation(); event.preventDefault(); window.clearAllHistory()">Clear All</button>
    </div>`;
    history.forEach(h => {
      const badge = getBadgeUI(h);
      html += `<div class="dropdown-item" onmousedown="window.applySuggestion('${escapeHtml(h)}')">
        <span class="dropdown-icon">🕒</span>
        <span style="flex: 1">${escapeHtml(h)}</span>
        ${badge.html}
        <button class="dropdown-item-remove" onmousedown="event.stopPropagation(); event.preventDefault(); window.deleteFromHistory('${escapeHtml(h)}')" title="Remove from history">&times;</button>
      </div>`;
    });
  }

  if (top100.length > 0) {
    html += `<div class="dropdown-section-title"><span><span class="dropdown-section-icon">🏆</span> TOP 100 UNREAL</span></div>`;
    top100.forEach(p => {
      const badge = getBadgeUI(p);
      html += `<div class="dropdown-item" onmousedown="window.applySuggestion('${escapeHtml(p)}')">
        <span class="dropdown-icon">🏆</span>
        <span style="flex: 1">${escapeHtml(p)}</span>
        ${badge.html}
      </div>`;
    });
  }

  dropdown.innerHTML = html;
  dropdown.style.display = 'block';
}

/**
 * Creates a compare input DOM element.
 * @param {number|string} id - Unique ID for the input group.
 * @param {string} [value=''] - Initial value.
 * @returns {HTMLElement} The input group element.
 */
export function renderCompareInput(id, value = '') {
  const div = document.createElement('div');
  div.className = 'compare-input-group';
  div.id = `compare-player-${id}`;
  div.innerHTML = `
    <input class="compare-input" type="text" autocomplete="off" spellcheck="false" value="${value}" 
           oninput="window.updateDropdown(this); window.updateCompareInputsState()" 
           style="position: relative; z-index: 1;" />
    <button class="clear-btn-compare" onmousedown="event.preventDefault();" onclick="window.clearCompareInput(${id})" id="clear-compare-${id}" 
            title="Clear input" style="z-index: 10; font-weight: 700;">&times;</button>
    <button class="remove-player-btn" onclick="window.removeComparePlayer(${id})" id="remove-compare-${id}"
            style="position: absolute; right: 6px; top: 50%; transform: translateY(-50%); background: rgba(239, 68, 68, 0.1); color: #ef4444; border: 1px solid rgba(239, 68, 68, 0.2); border-radius: 8px; width: 32px; height: 32px; display: none; align-items: center; justify-content: center; cursor: pointer; font-size: 1.1rem; transition: all 0.2s; z-index: 11; font-weight: 700;" 
            onmouseover="this.style.background='rgba(239, 68, 68, 0.2)'" onmouseout="this.style.background='rgba(239, 68, 68, 0.1)'" title="Remove player">&times;</button>
  `;
  return div;
}

/**
 * Updates the state (placeholders and button visibility) of comparison inputs.
 */
export function updateCompareInputsState() {
  const groups = document.querySelectorAll('.compare-input-group');
  const count = groups.length;

  groups.forEach((group, index) => {
    const input = group.querySelector('.compare-input');
    if (input) input.placeholder = `Player ${index + 1}...`;

    const removeBtn = group.querySelector('.remove-player-btn');
    const clearBtn = group.querySelector('.clear-btn-compare');

    if (count <= MIN_COMPARE_PLAYERS) {
      if (removeBtn) removeBtn.style.display = 'none';
      if (input) input.style.paddingRight = '48px'; 
      if (clearBtn) {
        const hasText = input.value.trim().length > 0;
        clearBtn.style.opacity = hasText ? '1' : '0';
        clearBtn.style.pointerEvents = hasText ? 'auto' : 'none';
      }
    } else {
      if (removeBtn) removeBtn.style.display = 'flex';
      if (input) input.style.paddingRight = '48px';
      if (clearBtn) {
        clearBtn.style.opacity = '0';
        clearBtn.style.pointerEvents = 'none';
      }
    }
  });

  const addBtn = document.getElementById('add-player-btn');
  if (addBtn) {
    if (count >= MAX_COMPARE_PLAYERS) {
      addBtn.style.display = 'none';
    } else {
      addBtn.style.display = 'block';
    }
  }
}

/**
 * Renders the comparison results in the UI.
 * @param {Object[]} playersData - Data for all compared players.
 * @param {string[]} [errors=[]] - Optional error messages to display.
 */
export function setCompareResult(playersData, errors = []) {
  const area = document.getElementById('result-area');
  if (!area) return;
  
  const errorHtml = errors.length > 0 
    ? `<div class="error-notice-mini" style="margin-top:16px; padding:12px; background:rgba(239,68,68,0.05); border:1px solid rgba(239,68,68,0.15); border-radius:12px; font-size:0.75rem; color:#fca5a5; max-width: 500px; margin-left: auto; margin-right: auto;">
        <div style="font-weight:700; margin-bottom:4px; opacity:0.8; text-transform:uppercase; letter-spacing:0.04em;">⚠️ Some players could not be synced:</div>
        ${errors.join('<br/>')}
       </div>`
    : '';

  // Find superlatives for badges
  let maxNet = -999999;
  let maxAvgKills = -1;
  let maxWR = -1;
  let maxMatches = -1;

  playersData.forEach(p => {
    if (p.netInt > maxNet) maxNet = p.netInt;
    const akVal = parseFloat(p.avgKills) || 0;
    if (akVal > maxAvgKills) maxAvgKills = akVal;
    const wrVal = parseFloat(p.winRate) || 0;
    if (wrVal > maxWR) maxWR = wrVal;
    if (p.matchCount > maxMatches) maxMatches = p.matchCount;
  });

  // Force sort by Net ELO descending
  playersData.sort((a, b) => b.netInt - a.netInt);

  const cards = playersData.map((p, index) => {
    const isPositive = p.netInt > 0;
    const isNegative = p.netInt < 0;
    const cls = isPositive ? 'positive' : isNegative ? 'negative' : 'neutral';
    
    const akVal = parseFloat(p.avgKills) || 0;
    const wrVal = parseFloat(p.winRate) || 0;

    const isEloLeader = p.netInt === maxNet && maxNet !== 0;
    const isKillLeader = akVal === maxAvgKills && maxAvgKills !== 0;
    const isWRLeader = wrVal === maxWR && maxWR !== 0;
    const isGrinder = p.matchCount === maxMatches && maxMatches !== 0;

    let rankColorStyle = 'color: #64748b;';
    let barColor = '#64748b';
    let rankGlow = '';
    if (index === 0) { 
      barColor = '#d4af37';
      rankColorStyle = `background: linear-gradient(180deg, #fde68a 0%, #d4af37 45%, #b45309 100%); -webkit-background-clip: text; -webkit-text-fill-color: transparent; filter: drop-shadow(0 0 2px rgba(212,175,55,0.3));`;
      rankGlow = 'rgba(212, 175, 55, 0.1)'; 
    } else if (index === 1) { 
      barColor = '#cbd5e1';
      rankColorStyle = `background: linear-gradient(180deg, #f8fafc 0%, #cbd5e1 45%, #64748b 100%); -webkit-background-clip: text; -webkit-text-fill-color: transparent;`;
      rankGlow = 'rgba(203, 213, 225, 0.08)'; 
    } else if (index === 2) { 
      barColor = '#a8763e';
      rankColorStyle = `background: linear-gradient(180deg, #fed7aa 0%, #a8763e 45%, #7c2d12 100%); -webkit-background-clip: text; -webkit-text-fill-color: transparent;`;
      rankGlow = 'rgba(168, 118, 62, 0.04)'; 
    }

    return `
      <div class="result-card" style="padding: 16px 20px; flex-direction: row; align-items: center; justify-content: space-between; margin-bottom: 12px; gap: 10px; position:relative; overflow:hidden; ${rankGlow ? `background: linear-gradient(90deg, ${rankGlow} 0%, transparent 100%);` : ''}">
        ${index < 3 ? `<div style="position:absolute; top:0; left:0; width:3px; height:100%; background:${barColor}; box-shadow: 0 0 10px ${barColor};"></div>` : ''}
        <div style="display: flex; align-items: center; gap: 16px; overflow: hidden;">
          <div style="font-size: 1.5rem; font-weight: 900; width: 34px; text-align: center; ${rankColorStyle}">#${index + 1}</div>
          <div style="display: flex; flex-direction: column; align-items: flex-start; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; gap: 8px;">
            <div style="display:flex; align-items:center; flex-wrap: wrap; gap:6px;">
                <a href="?player=${encodeURIComponent(p.username)}" target="_blank" class="clickable-player" title="Open player history in new tab" style="font-size: 1.1rem; font-weight: 700; color: #fff; text-decoration: none;">${escapeHtml(p.username)}</a>
                ${isEloLeader ? `<span style="display:inline-flex; align-items:center; gap:4px; background:rgba(139,92,246,0.15); color:var(--accent2); font-size:9px; font-weight:800; padding:2px 6px; border-radius:4px; text-transform:uppercase; border: 1px solid rgba(139,92,246,0.3); height: 16px;"><span style="font-size:10px; line-height:1;">🔥</span><span>Leader</span></span>` : ''}
                ${isKillLeader ? `<span style="display:inline-flex; align-items:center; gap:4px; background:rgba(16,185,129,0.15); color:#10b981; font-size:9px; font-weight:800; padding:2px 6px; border-radius:4px; text-transform:uppercase; border: 1px solid rgba(16,185,129,0.3); height: 16px;"><span style="font-size:10px; line-height:1;">💀</span><span>Kills Lead</span></span>` : ''}
                ${isWRLeader ? `<span style="display:inline-flex; align-items:center; gap:4px; background:rgba(59,130,246,0.15); color:#3b82f6; font-size:9px; font-weight:800; padding:2px 6px; border-radius:4px; text-transform:uppercase; border: 1px solid rgba(59,130,246,0.3); height: 16px;"><span style="font-size:10px; line-height:1;">👑</span><span>Elite WR</span></span>` : ''}
                ${isGrinder ? `<span style="display:inline-flex; align-items:center; gap:4px; background:rgba(245,158,11,0.15); color:#f59e0b; font-size:9px; font-weight:800; padding:2px 6px; border-radius:4px; text-transform:uppercase; border: 1px solid rgba(245,158,11,0.3); height: 16px;"><span style="font-size:10px; line-height:1;">⚡</span><span>Grinder</span></span>` : ''}
            </div>
            <div style="font-size: 0.78rem; color: var(--muted); display:flex; align-items:center; gap:8px;">
                <span style="background:rgba(139,92,246,0.08); border:1px solid rgba(139,92,246,0.15); padding:1px 6px; border-radius:4px; font-size: 0.65rem; color:var(--accent2); font-weight:700; text-transform:uppercase;">${escapeHtml(p.rank)}</span>
                • WR: ${escapeHtml(p.winRate)} • ${p.matchCount} match${p.matchCount !== 1 ? 'es' : ''} • ${p.totalKills || 0} Kills (avg ${p.avgKills || '0.00'})
            </div>
          </div>
        </div>
        <div style="display: flex; flex-direction: column; align-items: flex-end; flex-shrink: 0;">
            <div class="elo-change ${cls}" style="font-size: 2.1rem;">
                ${escapeHtml(p.netRaw)}
            </div>
            <div style="font-size: 0.65rem; color: var(--muted);">${escapeHtml(p.dayLabel)}</div>
        </div>
      </div>
    `;
  }).join('');

  area.innerHTML = `
    <div style="margin-bottom: 20px; text-align: center; color: var(--muted); font-size: 0.75rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.15em; opacity: 0.5;">
      DAILY ELO RANKING
    </div>
    <div class="days-wrapper" style="gap: 0;">${cards}</div>
    ${errorHtml}`;
  renderCompareChart(playersData);
}

// Global Bridge
window.MAX_COMPARE_PLAYERS = MAX_COMPARE_PLAYERS;
window.MIN_COMPARE_PLAYERS = MIN_COMPARE_PLAYERS;
window.setLoading = setLoading;
window.setError = setError;
window.updateClearBtn = updateClearBtn;
window.clearInput = clearInput;
window.showRefreshedAt = showRefreshedAt;
window.buildDayCard = buildDayCard;
window.renderChart = renderChart;
window.setResult = setResult;
window.updateDropdown = updateDropdown;
window.renderCompareInput = renderCompareInput;
window.updateCompareInputsState = updateCompareInputsState;
window.setCompareResult = setCompareResult;
window.renderCompareChart = renderCompareChart;

/**
 * Renders comparison chart for multiple players.
 * @param {Object[]} playersData - Array of player data objects.
 */
export function renderCompareChart(playersData) {
  const chartSection = document.getElementById('chart-section');
  const validPlayers = playersData.filter(p => p.todayProg && p.todayProg.length > 0);
  if (validPlayers.length === 0) {
    if (chartSection) chartSection.style.display = 'none';
    return;
  }

  if (chartSection) chartSection.style.display = 'block';
  const colors = ['#a855f7', '#10b981', '#3b82f6', '#ec4899', '#f59e0b'];
  
  const canvas = document.getElementById('elo-chart');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  
  if (eloChart) eloChart.destroy();

  const datasets = validPlayers.map((p, i) => ({
    label: '  ' + p.username,
    data: p.todayProg, 
    borderColor: colors[i % colors.length],
    borderWidth: 3,
    backgroundColor: colors[i % colors.length] + '12',
    fill: false,
    tension: 0,
    pointBackgroundColor: colors[i % colors.length],
    pointBorderColor: '#fff',
    pointBorderWidth: 1.5,
    pointHoverRadius: 6,
    pointRadius: 0,
    pointHitRadius: 25
  }));

  const targetDay = new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });
  const titleEl = document.querySelector('.chart-title');
  if (titleEl) titleEl.textContent = `Today's Session Evolution • ${targetDay}`;

  eloChart = new Chart(ctx, {
    type: 'line',
    plugins: [{
      id: 'legendMargin',
      beforeInit(chart) {
        const originalFit = chart.legend.fit;
        chart.legend.fit = function() {
          originalFit.bind(chart.legend)();
          this.height += 25;
        }
      }
    }, {
      id: 'verticalLine',
      afterDraw: (chart) => {
        const { ctx, scales: { y } } = chart;
        if (chart.tooltip?._active?.length) {
          const activePoint = chart.tooltip._active[0];
          const xPos = activePoint.element.x;
          ctx.save();
          ctx.setLineDash([5, 5]);
          ctx.beginPath();
          ctx.moveTo(xPos, y.top);
          ctx.lineTo(xPos, y.bottom);
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = 'rgba(168, 85, 247, 0.35)';
          ctx.stroke();
          ctx.restore();
        }
      }
    }],
    data: {
      datasets
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { 
          display: true, 
          position: 'top', 
          labels: { 
            color: '#94a3b8', 
            usePointStyle: true,
            pointStyle: 'circle',
            boxWidth: 8,
            font: { family: 'Outfit', size: 11, weight: 600 },
            padding: 40
          } 
        },
        title: { display: false },
        layout: {
          padding: { top: 10, bottom: 10, left: 10, right: 10 }
        },
        tooltip: {
          mode: 'nearest',
          axis: 'x',
          intersect: false,
          backgroundColor: 'rgba(17, 24, 39, 0.95)',
          borderColor: 'rgba(168, 85, 247, 0.4)',
          borderWidth: 1,
          padding: 12,
          boxWidth: 8,
          boxHeight: 8,
          usePointStyle: true,
          titleFont: { family: 'Outfit', size: 14, weight: 800 },
          bodyFont: { family: 'Outfit', size: 12, weight: 600 },
          bodySpacing: 10,
          itemPadding: 4,
          callbacks: {
            title: (context) => `Tracked Segment #${context[0].parsed.x}`,
            label: (context) => {
              const item = context.raw;
              if (!item) return '';
              const val = context.parsed.y;
              const name = context.dataset.label.trim();
              
              const trueX = item.trueX || item.x;
              let contextLabel = '';
              if (item.matchDelta > 1) {
                const start = trueX - item.matchDelta + 1;
                contextLabel = `(Grouped #${start}-${trueX})`;
              } else {
                contextLabel = `(Match #${trueX})`;
              }

              return ` ${name} ${contextLabel}  •  ${val > 0 ? '+' : ''}${val} ELO`;
            }
          }
        }
      },
      scales: {
        y: { 
          title: { display: true, text: 'Net ELO Change', color: '#64748b', font: { family: 'Outfit', size: 10, weight: 600 } },
          grid: { color: 'rgba(255, 255, 255, 0.05)' }, 
          ticks: { color: '#94a3b8' } 
        },
        x: { 
          type: 'linear',
          title: { display: true, text: 'Tracked Segments', color: '#64748b', font: { family: 'Outfit', size: 10, weight: 600 } },
          grid: { display: false }, 
          ticks: { color: '#94a3b8', stepSize: 1, precision: 0 } 
        }
      }
    }
  });
}
