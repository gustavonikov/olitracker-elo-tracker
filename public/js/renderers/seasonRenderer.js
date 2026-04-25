/**
 * SeasonRenderer - Responsible for rendering the historical grid and seasonal stats.
 */
class SeasonRenderer {
  /**
     * Renders the complete Season View.
     * @param {Object} seasonal - The seasonal data from the API.
     * @param {string} username - The player's name.
     */
  static buildSeasonView(seasonal, username) {
    if (!seasonal || !seasonal.history || seasonal.history.length === 0) {
      return `
                <div class="no-data-card" style="margin-top: 40px;">
                    <div class="no-data-icon">📊</div>
                    <div class="no-data-title">${escapeHtml(username)}</div>
                    <div class="no-data-msg">
                        No seasonal history data has been collected for this player yet.
                        <div style="display: flex; flex-direction: column; gap: 8px; margin-top: 20px;">
                          <div class="alert alert--info">
                            <span class="alert-label">Auto-Track</span>
                            <span>History starts building forward from your account creation date. Data prior to joining cannot be tracked, and <strong>nightly syncs</strong> will automatically populate your dashboard as you play.</span>
                          </div>
                        </div>
                    </div>
                </div>`;
    }

    // --- UX REFINERY: Sort History (Latest First) ---
    const monthsMap = { 'JANUARY': 0, 'FEBRUARY': 1, 'MARCH': 2, 'APRIL': 3, 'MAY': 4, 'JUNE': 5, 'JULY': 6, 'AUGUST': 7, 'SEPTEMBER': 8, 'OCTOBER': 9, 'NOVEMBER': 10, 'DECEMBER': 11 };

    const historySorted = [...seasonal.history].sort((a, b) => {
      const partsA = a.date.split(' ');
      const partsB = b.date.split(' ');
      const monthA = monthsMap[partsA[0].toUpperCase()] || 0;
      const dayA = parseInt(partsA[1], 10) || 0;
      const monthB = monthsMap[partsB[0].toUpperCase()] || 0;
      const dayB = parseInt(partsB[1], 10) || 0;

      if (monthB !== monthA) return monthB - monthA;
      return dayB - dayA;
    });

    // Derive activeDays and totalGain from history (matches > 0) to be immune to Redis counter drift
    const activeDays = seasonal.history.filter(d => d.matches > 0).length || 1;
    const totalGain = seasonal.history.reduce((sum, d) => sum + (d.gain || 0), 0);
    const seasonAvg = Math.round(totalGain / activeDays);

    const totalMatches = seasonal.history.reduce((acc, d) => acc + (d.matches || 0), 0);
    const avgMatchesPerDay = (totalMatches / activeDays).toFixed(1);

    const monthlyGroups = this._groupHistoryByMonth(historySorted, seasonAvg);
    const sortedMonthKeys = Object.keys(monthlyGroups).sort(() => 0);

    // --- RESTORE PEAK LOGIC ---
    const peak = seasonal.peak || { value: 0, date: 'N/A' };
    let peakDateFormatted = 'N/A';
    if (peak.date && peak.date !== 'N/A') {
      const parts = peak.date.split(' ');
      const month = parts[0].slice(0, 3).toUpperCase(); // Abbrev: APR, NOV, etc.
      const day = parseInt(parts[1], 10);
      peakDateFormatted = `${month} ${day}`;
    }

    // --- PEAK WIN RATE ---
    const peakWR = seasonal.peakWinRate || null;
    let peakWRDateFormatted = 'N/A';
    if (peakWR && peakWR.date && peakWR.date !== 'N/A') {
      const parts = peakWR.date.split(' ');
      peakWRDateFormatted = `${parts[0].slice(0, 3).toUpperCase()} ${parseInt(parts[1], 10)}`;
    }

    // --- PEAK MATCH KILLS ---
    const peakMatchKills = seasonal.peakMatchKills ?? null;
    let peakKillsDateFormatted = 'N/A';
    if (peakMatchKills && peakMatchKills.date && peakMatchKills.date !== 'N/A') {
      const parts = peakMatchKills.date.split(' ');
      peakKillsDateFormatted = `${parts[0].slice(0, 3).toUpperCase()} ${parseInt(parts[1], 10)}`;
    }

    return `
            <div class="season-container">
                <div class="season-stats-header">
                    <div class="stat-box">
                        <span class="label">DAILY AVG</span>
                        <span class="value stat-value-sm gain-bright">${seasonAvg >= 0 ? '+' : ''}${seasonAvg}<span class="stat-unit">ELO</span></span>
                    </div>
                    <div class="stat-box">
                        <span class="label">🏆 PEAK ELO <span class="peak-label-date">(${peakDateFormatted})</span></span>
                        <span class="value stat-value-sm gain-bright">${peak.value >= 0 ? '+' : ''}${peak.value}<span class="stat-unit">ELO</span></span>
                    </div>
                    <div class="stat-box">
                        <span class="label">PEAK WIN % <span class="peak-label-date">${peakWR ? '(' + peakWRDateFormatted + ')' : ''}</span></span>
                        <span class="value stat-value-sm text-blue">${peakWR ? peakWR.pct + '%' : 'N/A'}${peakWR ? '<span class="stat-unit">(' + peakWR.wins + 'W)</span>' : ''}</span>
                    </div>
                    <div class="stat-box">
                        <span class="label">AVG MATCHES</span>
                        <span class="value stat-value-sm">${avgMatchesPerDay}<span class="stat-unit">/&nbsp;DAY</span></span>
                    </div>
                    <div class="stat-box">
                        <span class="label">PEAK KILLS <span class="peak-label-date">${peakMatchKills ? '(' + peakKillsDateFormatted + ')' : ''}</span></span>
                        <span class="value stat-value-sm">${peakMatchKills ? peakMatchKills.kills + '<span class="stat-unit">kills</span>' : 'N/A'}</span>
                    </div>
                </div>

                <div class="history-groups">
                    ${sortedMonthKeys.map(monthKey => {
    const data = monthlyGroups[monthKey];
    const perfClass = data.perf >= 0 ? 'perf-up' : 'perf-down';
    const perfSign = data.perf >= 0 ? '+' : '';

    return `
                            <div class="month-section">
                                <h3 class="month-title">
                                    <span>${monthKey}</span>
                                    <span class="month-total">${data.totalGain >= 0 ? '+' : ''}${data.totalGain} <span>TOTAL GAIN</span></span>
                                    <span class="month-avg">${data.avg >= 0 ? '+' : ''}${data.avg} <span>AVG GAIN</span></span>
                                    ${data.avgWinPct != null ? `<span class="month-winrate">${data.avgWinPct}% <span>AVG WIN</span></span>` : ''}
                                    ${sortedMonthKeys.length > 1 ? `<span class="month-perf ${perfClass}">${perfSign}${data.perf}% PERF</span>` : ''}
                                </h3>
                                <div class="chips-grid">
                                    ${data.days.map(day => this._buildSuperChip(day)).join('')}
                                </div>
                            </div>
                        `;
  }).join('')}
                </div>
                
                <div class="alert alert--info" style="margin-top: 32px; margin-bottom: 16px;">
                    <span class="alert-label">Note</span>
                    <span>The current season started on March 19, but this tracker was launched on April 3, meaning earlier days are not tracked. Additionally, some metrics (like <strong>WIN%</strong>, Performance, and <strong>Peak Kills</strong>) were introduced later, so older chips only reflect the data collected at that time.</span>
                </div>
            </div>`;
  }

  /**
     * Groups the history array by month and year.
     * @param {Array} history
     * @param {number} seasonAvg - Global average to calculate relative performance
     */
  static _groupHistoryByMonth(history, seasonAvg) {
    const groups = {};
    history.forEach(entry => {
      const month = entry.date.split(' ')[0].toUpperCase();
      const year = new Date().getFullYear();
      const key = `${month} ${year}`;

      if (!groups[key]) groups[key] = { days: [], totalGain: 0, totalWins: 0, totalMatchesWithWins: 0, activeDays: 0 };
      groups[key].days.push(entry);
      groups[key].totalGain += (entry.gain || 0);
      if (entry.matches > 0) {
        groups[key].activeDays += 1;
      }
      if (entry.wins != null && entry.matches > 0) {
        groups[key].totalWins += entry.wins;
        groups[key].totalMatchesWithWins += entry.matches;
      }
    });

    // Calculate avg, win rate, and performance delta for each group
    for (const key in groups) {
      const data = groups[key];
      const monthActiveDays = data.activeDays || 1;
      data.avg = Math.round(data.totalGain / monthActiveDays);
      data.avgWinPct = data.totalMatchesWithWins > 0
        ? Math.round((data.totalWins / data.totalMatchesWithWins) * 100)
        : null;

      // Avoid division by zero, calculate delta % vs season
      if (seasonAvg > 0) {
        data.perf = Math.round(((data.avg / seasonAvg) - 1) * 100);
      } else {
        data.perf = 0;
      }
    }

    return groups;
  }

  /**
     * Calculates the average gain for the current month.
     */
  static _calculateCurrentMonthAvg(history) {
    const currentMonthName = new Date().toLocaleString('en-US', { month: 'long' }).toUpperCase();
    const currentMonthDays = history.filter(d => d.date.toUpperCase().startsWith(currentMonthName));

    if (currentMonthDays.length === 0) return 0;

    const total = currentMonthDays.reduce((acc, d) => acc + d.gain, 0);
    return Math.round(total / currentMonthDays.length);
  }

  static _getOrdinal(n) {
    const s = ['th', 'st', 'nd', 'rd'];
    const v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  }

  /**
     * Builds a single "Super Chip" for the grid.
     */
  static _buildSuperChip(day) {
    const gain = day.gain;
    const dateRaw = day.date;
    const dayNumRaw = parseInt(dateRaw.split(' ')[1], 10) || 0;
    const dayNum = dayNumRaw;

    let colorClass = 'chip-zero';
    if (gain >= 500) colorClass = 'chip-high-gain';
    else if (gain > 0) colorClass = 'chip-gain';
    else if (gain < 0) colorClass = 'chip-loss';

    const displayGain = `${gain >= 0 ? '+' : ''}${gain}`;
    const winPctStr = (day.wins != null && day.matches > 0)
      ? ` · ${Math.round((day.wins / day.matches) * 100)}% WR (${day.wins}W)`
      : '';
    const killsPeakStr = (day.maxMatchKills > 0) ? ` · ${day.maxMatchKills} kill peak` : '';
    const tooltip = `${dateRaw}: ${displayGain} ELO · ${day.matches} matches${winPctStr}${killsPeakStr}`;
    const rankBadge = day.rank ? `<span class="chip-rank">${day.rank}</span>` : '';

    return `
            <div class="super-chip ${colorClass}" data-tooltip="${tooltip}">
                <span class="day-num">${dayNum}</span>
                ${rankBadge}
                <span class="chip-val">
                    ${displayGain}<span class="chip-unit">ELO</span>
                </span>
            </div>`;
  }
}

// Global Exposure
if (typeof window !== 'undefined') {
  window.SeasonRenderer = SeasonRenderer;
}
