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
                    <div class="no-data-msg">No seasonal history recorded yet. Records start from your first search this season.</div>
                </div>`;
        }

        // --- UX REFINERY: Sort History (Latest First) ---
        const monthsMap = { 'JANUARY':0, 'FEBRUARY':1, 'MARCH':2, 'APRIL':3, 'MAY':4, 'JUNE':5, 'JULY':6, 'AUGUST':7, 'SEPTEMBER':8, 'OCTOBER':9, 'NOVEMBER':10, 'DECEMBER':11 };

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

        const monthlyGroups = this._groupHistoryByMonth(historySorted);
        const currentMonthAvg = this._calculateCurrentMonthAvg(seasonal.history);
        const peak = seasonal.peak || { value: 0, date: 'N/A' };
        
        // Format Peak Date (Clean numeric look)
        let peakDateFormatted = 'N/A';
        if (peak.date && peak.date !== 'N/A') {
            const parts = peak.date.split(' ');
            const month = parts[0].toUpperCase();
            const day = parseInt(parts[1], 10);
            peakDateFormatted = `${month} ${day}`;
        }

        return `
            <div class="season-container">
                <div class="season-stats-header">
                    <div class="stat-box" data-tooltip="Overall average ELO gain across all active days this season.">
                        <span class="label">SEASON AVG</span>
                        <span class="value" style="color: #4ade80">
                            ${seasonal.avgGain >= 0 ? '+' : ''}${seasonal.avgGain}
                        </span>
                    </div>
                    <div class="stat-box" data-tooltip="Average ELO gain for the current calendar month.">
                        <span class="label">MONTHLY AVG</span>
                        <span class="value" style="color: #4ade80">
                            ${currentMonthAvg >= 0 ? '+' : ''}${currentMonthAvg}
                        </span>
                    </div>
                    <div class="stat-box" data-tooltip="Your best single day ever.">
                        <span class="label">🏆 SEASON PEAK <span class="peak-label-date">(${peakDateFormatted})</span></span>
                        <span class="value" style="color: #4ade80">
                            ${peak.value >= 0 ? '+' : ''}${peak.value}
                        </span>
                    </div>
                </div>

                <div class="history-groups">
                    ${Object.entries(monthlyGroups).map(([month, data]) => `
                        <div class="month-section">
                            <h3 class="month-title">
                                <span>${month}</span>
                                <span class="month-avg">${data.avg >= 0 ? '+' : ''}${data.avg} AVG</span>
                            </h3>
                            <div class="chips-grid">
                                ${data.days.map(day => this._buildSuperChip(day)).join('')}
                            </div>
                        </div>
                    `).join('')}
                </div>

                <div class="season-notice" style="margin-top: 48px; padding: 16px; background: rgba(255, 255, 255, 0.02); border-radius: 12px; border: 1px dotted var(--border); text-align: center; font-size: 0.75rem; color: var(--muted); line-height: 1.5;">
                    <strong style="color: var(--accent2); text-transform: uppercase; letter-spacing: 0.05em;">Note:</strong> 
                    Detailed daily history tracking began on <strong>April 3, 2024</strong>. 
                    Data prior to this date is not available as the tracking system was initialized today.
                </div>
            </div>`;
    }

    /**
     * Groups the history array by month and year.
     */
    static _groupHistoryByMonth(history) {
        const groups = {};
        history.forEach(entry => {
            const month = entry.date.split(' ')[0].toUpperCase();
            const year = new Date().getFullYear();
            const key = `${month} ${year}`;
            
            if (!groups[key]) groups[key] = { days: [], totalGain: 0 };
            groups[key].days.push(entry);
            groups[key].totalGain += entry.gain;
        });

        // Calculate avg for each group
        for (const key in groups) {
            groups[key].avg = Math.round(groups[key].totalGain / groups[key].days.length);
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
        const s = ["th", "st", "nd", "rd"];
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
                <span class="chip-val">${displayGain}</span>
            </div>`;
    }
}

// Global Exposure
if (typeof window !== 'undefined') {
    window.SeasonRenderer = SeasonRenderer;
}
