/**
 * Service to handle Administrative View rendering (Dashboard).
 * Separates HTML/CSS logic from the main server routes.
 */

function renderDashboard(stats, secret, key) {
  const summary = stats.summary || {};

  return `
    <!DOCTYPE html>
    <html lang="en">
      <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Nikov's Tracker - Admin Analytics</title>
        <style>
          :root { 
            --p: #8b5cf6; 
            --bg: #0a0a0a; 
            --card: #141414; 
            --border: #262626; 
            --text: #f5f5f5; 
            --sub: #a3a3a3; 
            --success: #10b981;
            --danger: #f87171;
          }
          
          body { 
            font-family: -apple-system, system-ui, sans-serif; 
            background: var(--bg); 
            color: var(--text); 
            padding: 40px; 
            line-height: 1.5; 
            margin: 0; 
          }
          
          .container { max-width: 1200px; margin: 0 auto; }
          header { margin-bottom: 40px; }
          h1 { color: var(--p); font-size: 2rem; margin: 0 0 8px; }
          .subtitle { color: var(--sub); font-size: 0.95rem; margin: 0; }
          
          /* KPI Cards */
          .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 20px; margin-bottom: 40px; }
          .card { background: var(--card); padding: 24px; border-radius: 12px; border: 1px solid var(--border); box-shadow: 0 4px 12px rgba(0,0,0,0.5); }
          .card-label { font-size: 0.8rem; color: var(--sub); text-transform: uppercase; letter-spacing: 0.05em; font-weight: 600; margin-bottom: 8px; }
          .card-value { font-size: 2.2rem; font-weight: 700; color: var(--p); }
          
          /* Sections */
          section { margin-bottom: 40px; }
          h2 { font-size: 1.2rem; margin: 0 0 16px; border-left: 4px solid var(--p); padding-left: 12px; font-weight: 700; }
          
          /* Table Styles */
          .table-container { background: var(--card); border-radius: 12px; overflow: hidden; border: 1px solid var(--border); box-shadow: 0 4px 20px rgba(0,0,0,0.3); }
          table { width: 100%; border-collapse: collapse; }
          th { background: #1c1c1c; text-align: left; padding: 14px 20px; font-size: 0.75rem; color: var(--sub); text-transform: uppercase; letter-spacing: 0.05em; border-bottom: 1px solid var(--border); }
          td { padding: 14px 20px; border-bottom: 1px solid var(--border); font-size: 0.85rem; font-variant-numeric: tabular-nums; }
          tr:last-child td { border-bottom: none; }
          tr:hover td { background: #1a1a1a; }
          
          .method-val { font-size: 1rem; font-weight: 700; color: var(--p); }
          .time-cell { font-weight: 600; color: var(--text); }
          
          /* Radar Styles */
          .radar-card { border-radius: 12px; padding: 24px; margin-bottom: 40px; border: 1px solid var(--border); }
          .radar-card.safe { background: rgba(16, 185, 129, 0.05); border-color: rgba(16, 185, 129, 0.2); }
          .radar-card.danger { background: rgba(248, 113, 113, 0.05); border-color: rgba(248, 113, 113, 0.2); }
          .radar-title { display: flex; align-items: center; gap: 10px; margin-bottom: 12px; }
          .status-dot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; }
          .dot-success { background: var(--success); box-shadow: 0 0 10px var(--success); }
          .dot-danger { background: var(--danger); box-shadow: 0 0 10px var(--danger); }
          
          /* User Badges */
          .user-grid { display: flex; flex-wrap: wrap; gap: 10px; }
          .user-badge { background: #1a1523; border: 1px solid #4c1d95; color: #e9d5ff; padding: 8px 18px; border-radius: 20px; font-size: 0.85rem; font-weight: 600; text-transform: capitalize; }
          
          /* Action Footer */
          .actions-bar { background: #1a1523; border: 1px solid #4c1d95; padding: 24px; border-radius: 12px; display: flex; justify-content: space-between; align-items: center; }
          .btn { background: var(--p); color: white; text-decoration: none; padding: 12px 24px; border-radius: 8px; font-weight: 600; transition: all 0.2s; border: none; cursor: pointer; }
          .btn:hover { transform: translateY(-2px); box-shadow: 0 4px 12px rgba(139, 92, 246, 0.4); }
          
          pre { background: #000; padding: 15px; border-radius: 8px; font-size: 0.8rem; color: #4ade80; overflow-x: auto; max-height: 300px; display: none; margin-top: 20px; }
        </style>
      </head>
      <body>
        <div class="container">
          <header>
            <h1>Admin Analytics</h1>
            <p class="subtitle">Scraper usage telemetry for Oli Tracker. Data persistent via Vercel KV.</p>
          </header>
          
          <div class="grid">
            <div class="card">
              <div class="card-label">Total Today</div>
              <div class="card-value">${summary.today_total || 0}</div>
            </div>
            <div class="card">
              <div class="card-label">Avg Scrapes/Day</div>
              <div class="card-value">${summary.daily_avg || 0}</div>
            </div>
            <div class="card">
              <div class="card-label">Avg Scrapes/Hour (Today)</div>
              <div class="card-value">${summary.today_hourly_avg || 0}</div>
            </div>
          </div>

          <section>
            <h2>Hourly Activity (Last 48 Hours)</h2>
            <div class="table-container">
              <table>
                <thead>
                  <tr>
                    <th style="width:160px">Time (Local)</th>
                    <th>Lookup</th>
                    <th>Overlay</th>
                    <th>Compare</th>
                    <th>Cron (Auto)</th>
                    <th>Manual (Btn)</th>
                    <th>Boot</th>
                    <th>Auto-Sync</th>
                    <th>Other</th>
                  </tr>
                </thead>
                <tbody>
                  ${renderHourlyRows(stats)}
                </tbody>
              </table>
            </div>
          </section>

          <section>
            <h2>Searched Players Today <span style="color: var(--p);">(${stats.activeToday?.length || 0})</span></h2>
            <div class="user-grid">
              ${(stats.activeToday || []).sort().map(nick => `
                <div class="user-badge">${nick}</div>
              `).join('')}
            </div>
          </section>

          <section>
            ${renderSecurityRadar(stats)}
          </section>

          <div class="actions-bar">
            <div>
              <div style="font-weight:700; font-size:1.1rem">Global Synchronization</div>
              <div style="color:var(--sub); font-size:0.85rem">Manually trigger a full rank refresh for the Top 100 leaderboard.</div>
            </div>
            <a href="/api/admin/refresh-leaderboard?key=${secret || key}&source=admin" class="btn">Push Master Refresh</a>
          </div>

          <div style="margin-top: 60px; text-align: center; padding-bottom: 40px;">
            <button 
              onclick="const p=document.getElementById('raw-json'); p.style.display = p.style.display === 'block' ? 'none' : 'block';" 
              style="background:transparent; border:none; color:var(--sub); cursor:pointer; font-size:0.8rem; text-decoration:underline;"
            >Toggle Raw JSON Data</button>
            <pre id="raw-json">${JSON.stringify(stats, null, 2)}</pre>
          </div>
          
          <script>
            // Convert ISO timestamps to local readable time in the table
            document.querySelectorAll('.time-cell').forEach(el => {
              const date = new Date(el.dataset.utc);
              if (!isNaN(date)) {
                el.textContent = date.toLocaleDateString("en-US", {day:"2-digit", month:"short"}) + 
                                 ", " + date.getHours().toString().padStart(2, "0") + ":00h";
              }
            });
          </script>
        </div>
      </body>
    </html>
  `;
}

function renderHourlyRows(stats) {
  const hourly = stats.hourly || {};
  const sortedKeys = Object.keys(hourly).sort().reverse();

  if (sortedKeys.length === 0) {
    return '<tr><td colspan="9" style="text-align:center; padding: 40px; color:var(--sub);">No hourly data recorded yet.</td></tr>';
  }

  return sortedKeys.map(timeKey => {
    const sources = hourly[timeKey] || {};
    const getVal = (key) => {
      const val = sources[key] || 0;
      return val > 0 ? `<span class="method-val">${val}</span>` : '<span style="color:#333">-</span>';
    };

    return `
      <tr>
        <td class="time-cell" data-utc="${timeKey}"></td>
        <td>${getVal('Lookup')}</td>
        <td>${getVal('Overlay')}</td>
        <td>${getVal('Compare')}</td>
        <td style="color: #fbbf24">${getVal('Cron (Auto)')}</td>
        <td style="color: #c084fc">${getVal('Manual (Btn)')}</td>
        <td style="color: #60a5fa">${getVal('Boot')}</td>
        <td style="color: #34d399">${getVal('Auto-Sync')}</td>
        <td>${getVal('Other')}</td>
      </tr>
    `;
  }).join('');
}

function renderSecurityRadar(stats) {
  const errors = stats.recentErrors || [];
  
  if (errors.length === 0) {
    return `
      <div class="radar-card safe">
        <div class="radar-title">
          <span class="status-dot dot-success"></span>
          <h2 style="margin:0; border:none; padding:0;">Security Radar</h2>
        </div>
        <p style="margin:0; color:var(--success); font-weight:600; font-size:0.9rem;">Shield Active: No scraper blocks detected. All requests are healthy.</p>
      </div>
    `;
  }

  return `
    <div class="radar-card danger">
      <div class="radar-title">
        <span class="status-dot dot-danger"></span>
        <h2 style="margin:0; border:none; padding:0; color:var(--danger);">Security Radar (Incidents)</h2>
      </div>
      <div class="table-container" style="margin-top:15px; border-color: rgba(248, 113, 113, 0.2);">
        <table>
          <thead>
            <tr style="background: rgba(248, 113, 113, 0.05);">
              <th style="color:var(--danger); width:120px;">Time</th>
              <th style="color:var(--danger); width:80px;">Code</th>
              <th style="color:var(--danger); width:120px;">Target</th>
              <th style="color:var(--danger);">Message</th>
            </tr>
          </thead>
          <tbody>
            ${errors.slice(0, 10).map(err => `
              <tr>
                <td style="font-size:0.8rem; color:var(--sub);">${new Date(err.time).toLocaleTimeString()}</td>
                <td style="color:var(--danger); font-weight:700;">${err.code}</td>
                <td style="font-weight:600;">${err.player}</td>
                <td style="color:var(--sub); font-style:italic; font-size:0.8rem;">${err.msg}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

module.exports = {
  renderDashboard
};
