/**
 * UIController - Orchestrates the main UI state, tabs, and result rendering.
 * Acts as the glue between API data and Renderers.
 */
class UIController {
  /**
   * Sets the result area to loading state using High-Fidelity Skeleton Screens.
   * @param {string} mode - 'lookup' or 'compare'
   */
  static setLoading(mode = 'lookup') {
    const area = document.getElementById('result-area');
    const chartSection = document.getElementById('chart-section');
    const updatedAtBadge = document.getElementById('refresh-badge');

    // Kill any lingering UI pieces instantly
    if (chartSection) chartSection.style.display = 'none';
    if (updatedAtBadge) {
      updatedAtBadge.classList.remove('visible');
      updatedAtBadge.style.display = 'none'; // Force instant removal (bypassing CSS transitions)
    }

    if (!area) return;

    if (mode === 'overlay') {
      area.innerHTML = '';
      return;
    }

    if (mode === 'lookup') {
      area.innerHTML = `
        <div class="skeleton-card" style="height: 410px; padding: 0; display: flex; flex-direction: column; overflow: hidden; gap: 0; border: 1px solid rgba(255,255,255,0.06);">
          <div style="flex: 1; display: flex; align-items: center; justify-content: center;">
            <div class="skeleton" style="width: 320px; height: 110px; border-radius: 12px; background: linear-gradient(90deg, rgba(255,255,255,0.05) 25%, rgba(255,255,255,0.12) 50%, rgba(255,255,255,0.05) 75%); background-size: 200% 100%;"></div>
          </div>
          <div class="divider" style="opacity: 0.3;"></div>
          <div style="flex: 1.3; display: flex; align-items: center; justify-content: center;">
            <div class="skeleton" style="width: 440px; height: 160px; border-radius: 12px; background: linear-gradient(90deg, rgba(255,255,255,0.05) 25%, rgba(255,255,255,0.12) 50%, rgba(255,255,255,0.05) 75%); background-size: 200% 100%;"></div>
          </div>
        </div>`;
    } else if (mode === 'season') {
      area.innerHTML = `
        <div class="season-container">
          <!-- Cohesive Stats Header Skeleton -->
          <div class="skeleton-card" style="height: 160px; padding: 0; border-radius: 20px; border: 1px solid rgba(255,255,255,0.06);">
            <div class="skeleton" style="width: 100%; height: 100%; border-radius: 20px; background: linear-gradient(90deg, rgba(255,255,255,0.03) 25%, rgba(255,255,255,0.08) 50%, rgba(255,255,255,0.03) 75%); background-size: 200% 100%;"></div>
          </div>
          
          <div style="margin-top: 40px;">
            <!-- Grouped Monthly Section Skeleton (Cohesive Block) -->
            <div class="skeleton-card" style="height: 280px; padding: 0; border-radius: 18px; border: 1px solid rgba(255,255,255,0.04); opacity: 0.6;">
                <div class="skeleton" style="width: 100%; height: 100%; border-radius: 18px; background: linear-gradient(90deg, rgba(255,255,255,0.02) 25%, rgba(255,255,255,0.06) 50%, rgba(255,255,255,0.02) 75%); background-size: 200% 100%;"></div>
            </div>
          </div>
        </div>`;
    } else {
      const row = `
        <div class="skeleton-compare-row" style="padding: 16px 20px; display: flex; align-items: center; justify-content: space-between; gap: 10px;">
          <div style="display: flex; align-items: center; gap: 16px; flex: 1;">
            <div class="skeleton" style="width: 34px; height: 34px; border-radius: 4px; flex-shrink: 0; background: rgba(255,255,255,0.08);"></div>
            <div style="display: flex; flex-direction: column; gap: 8px; flex: 1;">
              <div class="skeleton" style="width: 120px; height: 18px; border-radius: 4px; background: rgba(255,255,255,0.08);"></div>
              <div class="skeleton" style="width: 200px; height: 12px; border-radius: 4px; opacity: 0.4; background: rgba(255,255,255,0.06);"></div>
            </div>
          </div>
          <div style="display: flex; flex-direction: column; align-items: flex-end; gap: 4px; flex-shrink: 0;">
            <div class="skeleton" style="width: 80px; height: 40px; border-radius: 6px; background: rgba(255,255,255,0.08);"></div>
            <div class="skeleton" style="width: 60px; height: 10px; opacity: 0.3; background: rgba(255,255,255,0.06);"></div>
          </div>
        </div>`;
      area.innerHTML = `
        <div style="margin-bottom: 24px; text-align: center; color: #cbd5e1; font-size: 0.8rem; font-weight: 800; text-transform: uppercase; letter-spacing: 0.12em;">
          SYNCING...
        </div>
        ${row}${row}${row}`;
    }
  }

  /**
   * Sets the result area to error state.
   */
  static setError(msg) {
    const area = document.getElementById('result-area');
    const chartSection = document.getElementById('chart-section');
    const updatedAtBadge = document.getElementById('refresh-badge');

    if (chartSection) chartSection.style.display = 'none';
    if (updatedAtBadge) updatedAtBadge.classList.remove('visible');
    if (area) {
      area.innerHTML = `
        <div class="error-card">
          <div class="error-icon">⚠️</div>
          <div class="error-title">Sync Error</div>
          <div class="error-msg">${msg}</div>
        </div>`;
    }
  }

  /**
   * Renders the lookup/season results in the UI.
   */
  static setResult(data, currentTab) {
    clearTimeout(UIController._rankRetryTimer); // Cancel any pending rank-chip cold-start retry

    const area = document.getElementById('result-area');
    const chartSection = document.getElementById('chart-section');
    const updatedAtBadge = document.getElementById('refresh-badge');

    // Tab Normalization
    const isSeason = currentTab === 'season';
    const isLookup = currentTab === 'lookup' || currentTab === 'today';

    if (isSeason) {
      if (area) {
        area.innerHTML = SeasonRenderer.buildSeasonView(data.seasonal, data.username);
        if (chartSection) chartSection.style.display = 'none';
        if (updatedAtBadge) {
          updatedAtBadge.classList.remove('visible');
          updatedAtBadge.style.display = 'none';
        }
      }
      return;
    }

    if (!isLookup) {
      if (currentTab === 'overlay') {
        if (area) area.innerHTML = '';
        if (chartSection) chartSection.style.display = 'none';
      }
      return;
    }

    // 1. Service Blocked (Cloudflare) Handling
    if (data.status === 'blocked') {
      if (chartSection) chartSection.style.display = 'none';
      if (updatedAtBadge) updatedAtBadge.classList.remove('visible');
      if (area) {
        area.innerHTML = AlertRenderer.renderServiceBlock(data.username || 'System', data.error, data.message);
      }
      return;
    }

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

    const isToday = (label) => {
      const l = label.toLowerCase();
      const t = targetDay.toLowerCase();
      return l === 'today' || l === 'live session' || l === t || l === t.replace(/ (\d)$/, ' 0$1');
    };

    if (displayDays.length > 0 && !isToday(displayDays[0].label)) {
      displayDays.unshift({
        label: targetDay,
        netChange: '0',
        entries: [],
        totalMatches: 0,
        currentElo: data.days[0].currentElo,
        rank: data.days[0].rank,
        winRate: '0%',
        wins: 0,
        totalKills: 0,
        avgKills: '0.00'
      });
    }

    const isAdmin = StorageService.isAdmin();
    const isOwner = isAdmin || StorageService.isOwner(data.username);

    const cards = displayDays.map((day, i) => {
      const isFirst = i === 0;
      return window.buildDayCard(day, {
        username: data.username,
        url: data.url,
        showName: isFirst,
        headerRank: data.headerRank,
        nextRankInfo: isFirst ? data.nextRank : null,
        leadRankInfo: isFirst ? data.leadRank : null,
        seasonal: isFirst ? data.seasonal : null,
        avatar: isFirst ? (data.avatar ?? null) : null,
        usedFallback: data._usedFallback,
        isOwner: isFirst && isOwner,
        rankRetried: data._rankRetried || false
      });
    }).join('');

    if (area) {
      area.innerHTML = `<div class="days-wrapper">${cards}</div>`;
      if (window.showRefreshedAt) window.showRefreshedAt(currentTab);
      if (window.renderChart) window.renderChart(data.progression);

      // Rank-chip cold-start retry: leaderboard may not be ready on first render.
      // If the player has a rank but ANY expected chip is missing, retry after 4s (silent).
      // Uses the same rank-based expectation logic as cardRenderer to avoid retrying for
      // legitimate nulls (e.g. rank #1 never has nextRank, rank #100 never has leadRank).
      const firstDay = displayDays[0];
      if (!data._rankRetried && firstDay?.rank) {
        const rankMatch = firstDay.rank.match(/#(\d+)/);
        const rankNum = rankMatch ? parseInt(rankMatch[1], 10) : null;
        const expectsNext = rankNum !== null && rankNum > 1;
        const expectsLead = rankNum !== null && rankNum < 100;
        const missingExpectedChip = (expectsNext && !data.nextRank) || (expectsLead && !data.leadRank);

        if (missingExpectedChip) {
          clearTimeout(UIController._rankRetryTimer);
          UIController._rankRetryTimer = setTimeout(async () => {
            if (!document.querySelector('.rank-chip.skeleton')) return;
            try {
              const freshData = await window.fetchPlayerData(data.username, 'rank-chip-retry');
              if (freshData) {
                freshData._rankRetried = true;
                UIController.setResult(freshData, currentTab);
              }
            } catch { /* silent — user can refresh manually if retry fails */ }
          }, 4000);
        }
      }
    }
  }

  /**
   * Renders comparison results.
   */
  static setCompareResult(playersData, errors = []) {
    const area = document.getElementById('result-area');
    if (!area) return;

    const errorHtml = errors.length > 0
      ? `<div class="error-notice-mini" style="margin-top:16px; padding:12px; background:rgba(239,68,68,0.05); border:1px solid rgba(239,68,68,0.15); border-radius:12px; font-size:0.75rem; color:#fca5a5; max-width: 500px; margin-left: auto; margin-right: auto;">
          <div style="font-weight:700; margin-bottom:4px; opacity:0.8; text-transform:uppercase; letter-spacing:0.04em;">⚠️ Some players could not be synced:</div>
          ${errors.join('<br/>')}
         </div>`
      : '';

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

      let rankColorStyle = 'color: var(--slate-500);';
      let barColor = 'var(--slate-500)';
      let rankGlow = '';
      if (index === 0) {
        barColor = 'var(--metal-gold-2)';
        rankColorStyle = 'background: linear-gradient(180deg, var(--metal-gold-1) 0%, var(--metal-gold-2) 45%, var(--metal-gold-3) 100%); -webkit-background-clip: text; -webkit-text-fill-color: transparent; filter: drop-shadow(0 0 2px rgba(212,175,55,0.3));';
        rankGlow = 'rgba(212, 175, 55, 0.1)';
      } else if (index === 1) {
        barColor = 'var(--metal-silver-2)';
        rankColorStyle = 'background: linear-gradient(180deg, var(--metal-silver-1) 0%, var(--metal-silver-2) 45%, var(--metal-silver-3) 100%); -webkit-background-clip: text; -webkit-text-fill-color: transparent;';
        rankGlow = 'rgba(203, 213, 225, 0.08)';
      } else if (index === 2) {
        barColor = 'var(--metal-bronze-2)';
        rankColorStyle = 'background: linear-gradient(180deg, var(--metal-bronze-1) 0%, var(--metal-bronze-2) 45%, var(--metal-bronze-3) 100%); -webkit-background-clip: text; -webkit-text-fill-color: transparent;';
        rankGlow = 'rgba(168, 118, 62, 0.04)';
      }

      return `
        <a href="?name=${encodeURIComponent(p.username)}" target="_blank" class="result-card clickable-card" style="padding: 16px 20px; flex-direction: row; align-items: center; justify-content: space-between; margin-bottom: 12px; gap: 10px; position:relative; overflow:hidden; ${rankGlow ? `background: linear-gradient(90deg, ${rankGlow} 0%, transparent 100%);` : ''}">
          ${index < 3 ? `<div style="position:absolute; top:0; left:0; width:3px; height:100%; background:${barColor}; box-shadow: 0 0 10px ${barColor};"></div>` : ''}
          <div style="display: flex; align-items: center; gap: 16px; min-width: 0; flex: 1;">
            <div style="font-size: 1.5rem; font-weight: 900; width: 34px; text-align: center; flex-shrink: 0; ${rankColorStyle}">#${index + 1}</div>
            <div style="display: flex; flex-direction: column; align-items: flex-start; min-width: 0; gap: 6px;">
              <div style="display:flex; align-items:center; flex-wrap: wrap; gap:6px;">
                  <span class="clickable-player" title="Open player history in new tab" style="font-size: 1.1rem; font-weight: 700; color: #fff; text-decoration: none;">${escapeHtml(p.username)}</span>
                  ${isEloLeader ? '<span style="display:inline-flex; align-items:center; gap:4px; background:rgba(139,92,246,0.15); color:var(--accent2); font-size:9px; font-weight:800; padding:2px 6px; border-radius:4px; text-transform:uppercase; border: 1px solid rgba(139,92,246,0.3); height: 16px;"><span style="font-size:10px; line-height:1;">🔥</span><span>Leader</span></span>' : ''}
                  ${isKillLeader ? '<span style="display:inline-flex; align-items:center; gap:4px; background:rgba(16,185,129,0.15); color:#10b981; font-size:9px; font-weight:800; padding:2px 6px; border-radius:4px; text-transform:uppercase; border: 1px solid rgba(16,185,129,0.3); height: 16px;"><span style="font-size:10px; line-height:1;">💀</span><span>Kills Lead</span></span>' : ''}
                  ${isWRLeader ? '<span style="display:inline-flex; align-items:center; gap:4px; background:rgba(59,130,246,0.15); color:#3b82f6; font-size:9px; font-weight:800; padding:2px 6px; border-radius:4px; text-transform:uppercase; border: 1px solid rgba(59,130,246,0.3); height: 16px;"><span style="font-size:10px; line-height:1;">👑</span><span>Elite WR</span></span>' : ''}
                  ${isGrinder ? '<span style="display:inline-flex; align-items:center; gap:4px; background:rgba(245,158,11,0.15); color:#f59e0b; font-size:9px; font-weight:800; padding:2px 6px; border-radius:4px; text-transform:uppercase; border: 1px solid rgba(245,158,11,0.3); height: 16px;"><span style="font-size:10px; line-height:1;">⚡</span><span>Grinder</span></span>' : ''}
              </div>
              <div style="display:flex; align-items:center; flex-wrap: wrap; gap: 6px; font-size: 0.78rem; color: var(--muted);">
                  <div class="compare-rank-badge-row"><span style="background:rgba(139,92,246,0.08); border:1px solid rgba(139,92,246,0.15); padding:1px 6px; border-radius:4px; font-size: 0.65rem; color:var(--accent2); font-weight:700; text-transform:uppercase; white-space: nowrap;">${escapeHtml(p.rank)}</span></div>
                  <span style="white-space: nowrap;">• WR: ${escapeHtml(p.winRate)}</span>
                  <span style="white-space: nowrap;">• ${p.matchCount} match${p.matchCount !== 1 ? 'es' : ''}</span>
                  <span style="white-space: nowrap;">• ${p.totalKills || 0} Kills (avg ${p.avgKills || '0.00'})</span>
              </div>
            </div>
          </div>
          <div style="display: flex; flex-direction: column; align-items: flex-end; flex-shrink: 0;">
              <div class="elo-change ${cls}" style="font-size: 2.1rem;">
                  ${escapeHtml(p.netRaw)}
              </div>
              <div style="font-size: 0.65rem; color: var(--muted);">${escapeHtml(p.dayLabel)}</div>
          </div>
        </a>
      `;
    }).join('');

    area.innerHTML = `
      <div style="margin-bottom: 24px; text-align: center; color: #cbd5e1; font-size: 0.8rem; font-weight: 800; text-transform: uppercase; letter-spacing: 0.12em;">
        DAILY RANKING
      </div>
      <div class="days-wrapper" style="gap: 0;">${cards}</div>
      ${errorHtml}`;
    if (window.renderCompareChart) window.renderCompareChart(playersData);
  }
}

// RESTORATION BRIDGE
if (typeof window !== 'undefined') {
  window.setLoading = (mode) => UIController.setLoading(mode);
  window.setError = (msg) => UIController.setError(msg);
  window.setResult = (data, currentTab) => UIController.setResult(data, currentTab);
  window.setCompareResult = (playersData, errors) => UIController.setCompareResult(playersData, errors);
  window.UIController = UIController;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = UIController;
}
