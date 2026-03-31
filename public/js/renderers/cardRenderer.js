/**
 * CardRenderer - Responsible for generating the HTML structure of player result cards.
 * Extracted from legacy ui.js for better maintainability.
 */
class CardRenderer {
  /**
   * Generates the HTML for a single day result card.
   * Logic preserved 100% from the original monolithic implementation.
   */
  static buildDayCard(day, username, url, showName, nextRankInfo, leadRankInfo) {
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
      if (typeLower.includes('victory') || typeLower === 'win') {
        matchStatusText = typeLower.includes('victory') ? type : 'Victory Royale';
        statusColor = '#fde68a';
        statusIcon = '🏆 ';
      } else if (typeLower.includes('top') || typeLower === 'top') {
        matchStatusText = typeLower.includes('top') ? type : 'Top Placement';
        statusColor = '#cbd5e1';
        statusIcon = '✨ ';
      } else if (typeLower.includes('defeat') || typeLower === 'loss') {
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
        const eloLabelText = isMulti ? 'ELO total' : 'ELO change';
        tooltipHtml += `<div style='color:var(--muted)'>${eloPart ? `${eloPart} ${eloLabelText}` : 'ELO data unknown'}${statsSnippet}</div>`;

        const numPart = parseInt(eloPart || '0', 10);
        const colorClass = numPart > 0 ? 'chip-pos' : numPart < 0 ? 'chip-neg' : 'chip-neu';

        if (!isMulti) {
          return `<span class="chip ${colorClass}" data-tooltip="${tooltipHtml.replace(/"/g, '&quot;')}">${escapeHtml(eloPart || '??')}</span>`;
        }

        const glowColor = numPart > 0 ? 'rgba(74, 222, 128, 0.3)' : numPart < 0 ? 'rgba(248, 113, 113, 0.3)' : 'rgba(148, 163, 184, 0.2)';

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
          ${(nextRankInfo || leadRankInfo) ? `
            <div class="rank-badges-container">
              ${nextRankInfo ? `
                <div class="rank-chip next-rank-chip" data-tooltip="Target: ${nextRankInfo.targetElo} ELO (Rank ${nextRankInfo.targetRank})">
                  Next: <strong>${escapeHtml(nextRankInfo.targetRank)}</strong> <span class="rank-chip-value">(+${nextRankInfo.eloNeeded})</span>
                </div>
              ` : ''}
              ${leadRankInfo ? `
                <div class="rank-chip lead-rank-chip" data-tooltip="Defense: ${leadRankInfo.targetElo} ELO (Rank ${leadRankInfo.targetRank})">
                  Lead: <strong>${escapeHtml(leadRankInfo.targetRank)}</strong> <span class="rank-chip-value">(${leadRankInfo.leadElo >= 0 ? '-' : '+'}${Math.abs(leadRankInfo.leadElo)})</span>
                </div>
              ` : ''}
            </div>
          ` : ''}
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
          <div class="breakdown-label">${day.entries.length} match records</div>
          <div class="chips">
            ${chipsHtml || `<div style="grid-column: 1 / -1; text-align: center; padding: 10px; color: var(--muted); font-size: 0.8rem; font-style: italic; opacity: 0.6;">No matches recorded yet.</div>`}
          </div>
        </div>
        ${sessionNotice}
      </div>`;
  }
}

// RESTORATION BRIDGE
if (typeof window !== 'undefined') {
  window.buildDayCard = (day, username, url, showName, nextRankInfo, leadRankInfo) => CardRenderer.buildDayCard(day, username, url, showName, nextRankInfo, leadRankInfo);
  window.CardRenderer = CardRenderer;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = CardRenderer;
}
