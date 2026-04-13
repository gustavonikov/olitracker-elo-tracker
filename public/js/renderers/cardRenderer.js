/**
 * CardRenderer - Responsible for generating the HTML structure of player result cards.
 * Extracted from legacy ui.js for better maintainability.
 *
 * Refactored: monolithic buildDayCard split into focused private static methods.
 * All original behavior is preserved 100% — only structure changed.
 */
class CardRenderer {

  // ---------------------------------------------------------------------------
  // PRIVATE HELPERS
  // ---------------------------------------------------------------------------

  /**
   * Resolves a match type string into display metadata (text, color, icon).
   * Centralizes the win/top/defeat logic that was previously duplicated 3×.
   *
   * @param {string} type - Raw match type string (e.g. "Victory (Solos)", "Defeat").
   * @returns {{ text: string, color: string, icon: string }}
   */
  static _getMatchStatusMeta(type) {
    const t = (type || '').toLowerCase();
    if (t.includes('victory') || t === 'win') {
      return { text: t.includes('victory') ? type : 'Victory Royale', color: '#fde68a', icon: '🏆 ' };
    }
    if (t.includes('top') || t === 'top') {
      return { text: t.includes('top') ? type : 'Top Placement', color: '#cbd5e1', icon: '✨ ' };
    }
    if (t.includes('defeat') || t === 'loss') {
      return { text: t.includes('defeat') ? type : 'Defeat', color: '#ef4444', icon: '😞 ' };
    }
    return { text: '', color: 'var(--muted)', icon: '' };
  }

  /**
   * Builds the kills/outlived stats row HTML for chip tooltips.
   * Extracted from the inline `buildStatsHtml` closure.
   *
   * @param {string} kills
   * @param {string} outlived
   * @returns {string}
   */
  static _buildStatsSnippet(kills, outlived) {
    if (!kills && !outlived) return '';
    return `<div style='margin-top:8px; padding-top:8px; border-top:1px solid rgba(255,255,255,0.1); display:flex; gap:12px; align-items:center;'>
      ${kills ? `<span>💀 ${kills} Kills</span>` : ''}
      ${kills && outlived ? '<span style=\'opacity: 0.3;\'>|</span>' : ''}
      ${outlived ? `<span>👥 ${outlived} Outlived</span>` : ''}
    </div>`;
  }

  /**
   * Renders a grouped chip (e.g. ×5 matches, or a single grouped match).
   *
   * @param {Object} p - Chip parameters.
   * @returns {string}
   */
  static _buildGroupedChipHtml(p) {
    const { n, countNum, isMulti, eloPart, matchIndexStart, matchIndexEnd,
      statusColor, statusIcon, matchStatusText, type, statsSnippet } = p;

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

    // Single grouped match (×1): render as simple chip
    if (!isMulti) {
      return `<span class="chip ${colorClass}" data-tooltip="${tooltipHtml.replace(/"/g, '&quot;')}">${escapeHtml(eloPart || '??')}</span>`;
    }

    // Multi grouped chip: cycler animation between ELO and count
    const glowColor = numPart > 0
      ? 'rgba(74, 222, 128, 0.3)'
      : numPart < 0 ? 'rgba(248, 113, 113, 0.3)' : 'rgba(148, 163, 184, 0.2)';

    return `
      <span class="chip chip-grouped ${colorClass}"
             style="box-shadow: 0 0 12px ${glowColor}; border-style: dashed !important;"
             data-tooltip="${tooltipHtml.replace(/"/g, '&quot;')}">
        <span class="cycler-elo">${escapeHtml(eloPart || '??')}</span>
        <span class="cycler-count">×${n}</span>
      </span>`;
  }

  /**
   * Renders a single (non-grouped) match chip.
   *
   * @param {Object} p - Chip parameters.
   * @returns {string}
   */
  static _buildSingleChipHtml(p) {
    const { eloRaw, matchIndex, statusColor, statusIcon, matchStatusText, type, statsSnippet } = p;

    const num = parseInt(eloRaw, 10);
    const chipCls = (eloRaw && num > 0) ? 'chip-pos' : (eloRaw && num < 0) ? 'chip-neg' : 'chip-neu';

    let tooltipHtml = `<div style='margin-bottom:6px; font-weight:700;'>Match #${matchIndex}</div>`;
    if (type) {
      tooltipHtml += `<div style='color:${statusColor}; font-weight:600; font-size:0.8rem; margin-bottom:4px;'>${statusIcon}${matchStatusText}</div>`;
    }
    tooltipHtml += `<div style='color:var(--muted)'>${eloRaw != null && eloRaw !== '' ? `${eloRaw} ELO change` : 'ELO not tracked'}${statsSnippet}</div>`;

    return `<span class="chip ${chipCls}" data-tooltip="${tooltipHtml.replace(/"/g, '&quot;')}">${escapeHtml(eloRaw || '??')}</span>`;
  }

  /**
   * Orchestrates chip rendering for all entries of a day.
   * Manages the `matchesProcessed` counter internally with the same
   * increment order as the original implementation.
   *
   * @param {string[]} entries - Raw chip strings (e.g. "+45|3|10|Victory").
   * @param {number} totalMatches
   * @returns {string}
   */
  static _buildChipsHtml(entries, totalMatches) {
    let matchesProcessed = 0;

    return entries.map(e => {
      const parts = e.split('|');
      const header = parts[0] || '';
      const kills = parts[1] || '';
      const outlived = parts[2] || '';
      const type = parts[3] || '';

      const isGrouped = header.startsWith('×');
      const colonIdx = header.indexOf(':');
      const hasElo = colonIdx >= 0;

      const { text: matchStatusText, color: statusColor, icon: statusIcon } =
        CardRenderer._getMatchStatusMeta(type);
      const statsSnippet = CardRenderer._buildStatsSnippet(kills, outlived);

      if (isGrouped) {
        const firstSep = hasElo ? colonIdx : header.length;
        const countPart = header.slice(0, firstSep);
        const n = countPart.slice(1);
        const countNum = parseInt(n, 10);
        const isMulti = countNum > 1;
        const eloPart = hasElo ? header.slice(colonIdx + 1) : null;

        // Indexes BEFORE incrementing (matches original)
        const matchIndexEnd = totalMatches - matchesProcessed;
        const matchIndexStart = matchIndexEnd - countNum + 1;
        matchesProcessed += countNum;

        return CardRenderer._buildGroupedChipHtml({
          n, countNum, isMulti, eloPart,
          matchIndexStart, matchIndexEnd,
          statusColor, statusIcon, matchStatusText, type, statsSnippet
        });
      }

      // Single chip: increment FIRST, then calculate index (matches original)
      matchesProcessed += 1;
      const eloRaw = header;
      const matchIndex = totalMatches - (matchesProcessed - 1);

      return CardRenderer._buildSingleChipHtml({
        eloRaw, matchIndex,
        statusColor, statusIcon, matchStatusText, type, statsSnippet
      });
    }).join('');
  }

  /**
   * Builds the player header section:
   * favorite button, name, rank badge, source link, and next/lead rank chips.
   *
   * @param {Object} day
   * @param {string} username
   * @param {string} url
   * @param {boolean} isFav
   * @param {Object|null} seasonal
   * @returns {string}
   */
  static _buildPlayerHeader(day, username, url, isFav, nextRankInfo, leadRankInfo, seasonal, isOwner = false) {
    const safeUser = escapeHtml(username);
    const radarId = `radar-${safeUser.toLowerCase().replace(/\s+/g, '_')}`;
    const isTracked = seasonal && seasonal.isTracked;

    const radarBtn = isOwner ? `
          <button id="${radarId}" class="radar-btn ${isTracked ? 'active' : ''}" data-player="${safeUser.toLowerCase()}"
            ${isTracked ? '' : `onclick="window.activateTracking('${safeUser}', this)"`}
            data-tooltip="${isTracked ? 'Daily ELO history active ✓' : 'Activate Daily ELO History. Requires 15 active searches per month to stay active.'}">  
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" style="vertical-align:middle;">
              <circle cx="12" cy="12" r="10" stroke-width="1.5"/>
              <circle cx="12" cy="12" r="6.5" stroke-width="1.5"/>
              <circle cx="12" cy="12" r="3" stroke-width="1.5"/>
              <line class="radar-sweep" x1="12" y1="12" x2="12" y2="2" stroke-width="1.5" stroke-linecap="round"/>
              <circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/>
            </svg>
          </button>` : '';

    return `<div class="result-player">
        <div class="result-player-header">
          ${radarBtn}
          <button class="fav-btn ${isFav ? 'active' : ''}" data-name="${safeUser}" onclick="window.toggleFavorite('${safeUser}')" title="Favorite player">
            ${isFav ? '★' : '☆'}
          </button>
          <div class="result-player-name">${safeUser}</div>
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
      <div class="divider"></div>`;
  }

  /**
   * Builds the ELO section: label, big net number, and stats row (ELO, win rate, kills, matches).
   */
  static _buildEloSection(day, matchCount, cls, displayNet, estimatedNote, utcNote, seasonal) {
    const avgHtml = (seasonal && seasonal.isTracked && seasonal.avgGain !== undefined)
      ? `<span class="elo-avg-label" data-tooltip="Seasonal Average: ${seasonal.avgGain >= 0 ? '+' : ''}${seasonal.avgGain} ELO per active day.">
          (${seasonal.avgGain >= 0 ? '+' : ''}${seasonal.avgGain} <span class="avg-label-text">AVG</span>)
         </span>`
      : '';

    return `<div class="elo-section">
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
        <div class="elo-wrapper-main">
          <div class="elo-centered-group">
            <div class="elo-change ${cls}">${displayNet}${estimatedNote}</div>
            ${avgHtml}
          </div>
        </div>
        ${(day.currentElo || day.winRate) ? `<div class="elo-total">
          ${day.currentElo ? `Current: <strong>${escapeHtml(String(day.currentElo))} ELO</strong>` : ''}
          ${(day.currentElo && day.winRate) ? '<span class="elo-separator">|</span>' : ''}
          ${day.winRate ? `Win Rate: <strong>${escapeHtml(day.winRate)}</strong>${day.wins != null ? ` <span class="elo-stat-sub">(${day.wins})</span>` : ''}` : ''}
          ${(day.totalKills != null) ? `
            <span class="elo-separator">|</span>
            Kills: <strong>${day.totalKills}</strong> <span class="elo-stat-sub">(avg: ${day.avgKills})</span>
          ` : ''}
          <span class="elo-separator">|</span>
          Matches: <strong>${matchCount}</strong>
        </div>` : ''}
      </div>`;
  }

  /**
   * Builds the session notice shown below older (non-current) day cards.
   */
  static _buildSessionNotice(showName) {
    if (showName) return '';
    return `<div class="session-notice">
         <strong class="session-notice-label">Notice:</strong> Older session data is <strong>temporary</strong>. Access to these earlier matches depends on each profile's Oli Tracker history, which may not be available for all players or once today's match logs cycle out older records.
       </div>`;
  }

  // ---------------------------------------------------------------------------
  // PUBLIC API
  // ---------------------------------------------------------------------------

  /**
   * Generates the HTML for a single day result card.
   * Now acts as an orchestrator, delegating each section to a focused private method.
   *
   * @param {Object} day - The day data object from the API.
   * @param {Object} context - Rendering context (Parameter Object pattern).
   * @param {string} context.username - Epic username.
   * @param {string} context.url - Profile URL to Oli Tracker.
   * @param {boolean} [context.showName=false] - Whether to render the player header section.
   * @param {Object|null} [context.nextRankInfo=null] - Next rank promotion info.
   * @param {Object|null} [context.leadRankInfo=null] - Current rank defense info.
   * @param {Object|null} [context.seasonal=null] - Seasonal stats for the Radar section.
   * @param {boolean} [context.usedFallback=false] - True if data came from the HTML scraper instead of the API.
   * @param {boolean} [context.isOwner=false] - True if the logged-in user is the owner of this card (or admin). Controls radar button visibility.
   * @returns {string} The rendered card HTML.
   */
  static buildDayCard(day, context = {}) {
    const {
      username,
      url,
      showName = false,
      nextRankInfo = null,
      leadRankInfo = null,
      seasonal = null,
      usedFallback = false,
      isOwner = false
    } = context;

    const net = String(day.netChange);
    const netNum = parseInt(net, 10);
    const cls = netNum > 0 ? 'positive' : netNum < 0 ? 'negative' : 'neutral';

    const matchCount = day.totalMatches ?? day.entries.length;
    const isFallback = usedFallback === true;
    const displayNet = escapeHtml(net);
    const chipsHtml = CardRenderer._buildChipsHtml(day.entries, matchCount);

    const estimatedNote = day.netIsEstimated
      ? '<span class="estimated-note" data-tooltip="Session started with grouped matches — variation for the initial block is estimated based on the first recorded match.">*</span>'
      : '';

    const isFav = getFavorites().includes(username);

    const resetDate = new Date();
    resetDate.setUTCHours(0, 0, 0, 0);
    const localResetTime = resetDate.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const utcNote = `Oli Tracker resets the tracking day at 00:00 UTC (approx. ${localResetTime} your time). This is why late-night matches may appear in a new block.`;

    return `
      <div class="result-card" data-net="${day.netChange}">
        ${showName ? CardRenderer._buildPlayerHeader(day, username, url, isFav, nextRankInfo, leadRankInfo, seasonal, isOwner) : ''}
        ${CardRenderer._buildEloSection(day, matchCount, cls, displayNet, estimatedNote, utcNote, seasonal)}
        <div class="breakdown">
          <div class="breakdown-label">
          ${day.entries.length} match records ${matchCount !== day.entries.length ? `(${matchCount} matches)` : ''}
          ${(isFallback && matchCount !== day.entries.length) ? `
          <span class="info-icon" data-tooltip="The difference between records and matches is due to grouping in Oli Tracker during offline periods. Keep their website open while playing to record matches individually.">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="10"></circle>
              <line x1="12" y1="16" x2="12" y2="12"></line>
              <line x1="12" y1="8" x2="12.01" y2="8"></line>
            </svg>
          </span>
          ` : ''}
        </div>
          <div class="chips">
            ${chipsHtml || '<div style="grid-column: 1 / -1; text-align: center; padding: 10px; color: var(--muted); font-size: 0.8rem; font-style: italic; opacity: 0.6;">No matches recorded yet.</div>'}
          </div>
        </div>
        ${CardRenderer._buildSessionNotice(showName)}
      </div>`;
  }
}

// RESTORATION BRIDGE
if (typeof window !== 'undefined') {
  window.buildDayCard = (day, context) => CardRenderer.buildDayCard(day, context);
  window.CardRenderer = CardRenderer;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = CardRenderer;
}
