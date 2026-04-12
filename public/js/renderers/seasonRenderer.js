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
                    <div class="no-data-icon">⏳</div>
                    <div class="no-data-title">${escapeHtml(username)}</div>
                    <div class="no-data-msg">
                        No seasonal history recorded yet or deactivated due to inactivity.
                        <br><br>
                        <strong style="color:var(--accent)">Activation:</strong>
                        Click the <strong>History Radar icon</strong> <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" style="vertical-align:-3px; margin: 0 2px;"><circle cx="12" cy="12" r="10" stroke-width="1.5"></circle><circle cx="12" cy="12" r="6.5" stroke-width="1.5"></circle><circle cx="12" cy="12" r="3" stroke-width="1.5"></circle><line class="radar-sweep" x1="12" y1="12" x2="12" y2="2" stroke-width="1.5" stroke-linecap="round"></line><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"></circle></svg> on your card to enable daily history.
                        <br><br>
                        <strong style="color:var(--accent2)">Policy:</strong>
                        <span style="opacity: 0.8; font-size: 0.9em;">To keep the system efficient, the radar pauses automatically if you have <strong>fewer than 15 active searches of your username</strong> in a 30-day window (evaluated after your first month of tracking). Simply click the icon again to resume.</span>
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

    const totalGain = seasonal.totalGain || 0;
    const activeDays = seasonal.activeDays || 1;
    const seasonAvg = Math.round(totalGain / activeDays);

    // --- ENRICHMENT: VOLUME METRICS ---
    const totalMatches = seasonal.history.reduce((acc, d) => acc + (d.matches || 0), 0);
    const avgMatchesPerDay = (totalMatches / activeDays).toFixed(1);

    const monthlyGroups = this._groupHistoryByMonth(historySorted, seasonAvg);
    const sortedMonthKeys = Object.keys(monthlyGroups).sort(() => 0);

    // --- RESTORE PEAK LOGIC ---
    const peak = seasonal.peak || { value: 0, date: 'N/A' };
    let peakDateFormatted = 'N/A';
    if (peak.date && peak.date !== 'N/A') {
      const parts = peak.date.split(' ');
      const month = parts[0].toUpperCase();
      const day = parseInt(parts[1], 10);
      peakDateFormatted = `${month} ${day}`;
    }

    // --- ACTIVATION DATE LOGIC (SERVER-FIRST WITH SMART CACHE) ---
    const cacheKey = `activation_date_${username.toLowerCase()}`;
    const cachedDate = localStorage.getItem(cacheKey);
    
    // Priority 1: Official server date | Priority 2: Cache | Priority 3: Oldest history record
    let displayBeginDate = seasonal.activationDate || cachedDate || (historySorted.length > 0 ? historySorted[historySorted.length - 1].date : 'April 2026');

    // Proactive Cache Sync: update whenever the server or history provides a better/new value
    if (displayBeginDate && displayBeginDate !== 'April 2026' && displayBeginDate !== cachedDate) {
      localStorage.setItem(cacheKey, displayBeginDate);
      console.log(`[SeasonRenderer] 🔄 Synced activation date to [${displayBeginDate}] for ${username}`);
    }

    return `
            <div class="season-container">
                <div class="season-stats-header">
                    <div class="stat-box">
                        <span class="label">DAILY AVG</span>
                        <span class="value" style="color: #4ade80">${seasonAvg >= 0 ? '+' : ''}${seasonAvg}<span style="font-size: 1rem; opacity: 0.9; margin-left: 4px; letter-spacing: 0.05em; font-weight: 800;">ELO</span></span>
                    </div>
                    <div class="stat-box">
                        <span class="label">AVG MATCHES</span>
                        <span class="value" style="color: #4ade80">${avgMatchesPerDay}<span style="font-size: 1rem; opacity: 0.9; margin-left: 4px; font-weight: 800; letter-spacing: 0.05em;">/&nbsp;DAY</span></span>
                    </div>
                    <div class="stat-box">
                        <span class="label">🏆 PEAK ELO <span class="peak-label-date">(${peakDateFormatted})</span></span>
                        <span class="value gain" style="color: #4ade80">${peak.value >= 0 ? '+' : ''}${peak.value}<span style="font-size: 1rem; opacity: 0.9; margin-left: 4px; letter-spacing: 0.05em; font-weight: 800;">ELO</span></span>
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
                                    <span class="month-total">${data.totalGain >= 0 ? '+' : ''}${data.totalGain} TOTAL GAIN</span>
                                    <span class="month-avg">${data.avg >= 0 ? '+' : ''}${data.avg} AVG GAIN</span>
                                    ${sortedMonthKeys.length > 1 ? `<span class="month-perf ${perfClass}">${perfSign}${data.perf}% PERF</span>` : ''}
                                </h3>
                                <div class="chips-grid">
                                    ${data.days.map(day => this._buildSuperChip(day)).join('')}
                                </div>
                            </div>
                        `;
  }).join('')}
                </div>

                <div class="season-notice" style="margin-top: 48px; padding: 16px; background: rgba(255,255,255,0.015); border: 1px dashed rgba(255,255,255,0.08); border-radius: 12px; text-align: center; font-size: 0.8rem; color: var(--muted); line-height: 1.6;">
                    <div style="margin-bottom: 8px;">
                      <strong style="color: var(--accent2); text-transform: uppercase; letter-spacing: 0.05em;">Note:</strong> 
                      Detailed tracking for <strong>${escapeHtml(username)}</strong> began on <strong>${displayBeginDate}</strong>. Data prior to this date is unavailable.
                    </div>
                    <div style="opacity: 0.85;">
                      <strong style="color: var(--accent2); text-transform: capitalize; letter-spacing: 0.05em;">Policy:</strong> 
                      Radar tracking requires 15+ active days of profile visits every month to remain active.
                    </div>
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

      if (!groups[key]) groups[key] = { days: [], totalGain: 0 };
      groups[key].days.push(entry);
      groups[key].totalGain += (entry.gain || 0);
    });

    // Calculate avg and performance delta for each group
    for (const key in groups) {
      const data = groups[key];
      data.avg = Math.round(data.totalGain / data.days.length);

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
    const dayNum = dayNumRaw; // Clean numeric look

    let colorClass = 'chip-zero';
    if (gain >= 500) colorClass = 'chip-high-gain';
    else if (gain > 0) colorClass = 'chip-gain';
    else if (gain < 0) colorClass = 'chip-loss';

    const displayGain = `${gain >= 0 ? '+' : ''}${gain}`;
    const tooltip = `${dateRaw}: ${displayGain} ELO (${day.matches} matches)`;

    return `
            <div class="super-chip ${colorClass}" data-tooltip="${tooltip}">
                <span class="day-num">${dayNum}</span>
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
