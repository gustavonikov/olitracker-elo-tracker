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
          h1 { color: var(--p); font-size: 2rem; margin-bottom: 8px; }
          .subtitle { color: var(--sub); margin-bottom: 40px; font-size: 0.95rem; }
          
          /* KPI Cards */
          .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 20px; margin-bottom: 40px; }
          .card { background: var(--card); padding: 24px; border-radius: 12px; border: 1px solid var(--border); box-shadow: 0 4px 12px rgba(0,0,0,0.5); }
          .card-label { font-size: 0.8rem; color: var(--sub); text-transform: uppercase; letter-spacing: 0.05em; font-weight: 600; margin-bottom: 8px; }
          .card-value { font-size: 2.2rem; font-weight: 700; color: var(--p); }
          
          /* Table Styles */
          h2 { font-size: 1.25rem; margin-bottom: 16px; border-left: 4px solid var(--p); padding-left: 12px; }
          table { width: 100%; border-collapse: collapse; background: var(--card); border-radius: 12px; overflow: hidden; border: 1px solid var(--border); margin-bottom: 40px; }
          th { background: #1c1c1c; text-align: left; padding: 14px 20px; font-size: 0.8rem; color: var(--sub); border-bottom: 1px solid var(--border); }
          td { padding: 14px 20px; border-bottom: 1px dotted var(--border); font-size: 0.85rem; font-variant-numeric: tabular-nums; }
          tr:hover td { background: #1a1a1a; }
          
          .method-val { display: inline-block; padding: 2px 0; margin-right: 8px; font-size: 1rem; }
          .method-val b { color: var(--p); font-weight: 700; }
          
          .source-tag { font-size: 0.7rem; padding: 1px 6px; border-radius: 4px; background: #333; color: #fff; margin-right: 5px; font-weight: 600; font-family: monospace; }
          .st-lookup { background: #1e3a8a; } 
          .st-overlay { background: #3b0764; } 
          .st-compare { background: #14532d; }
          
          /* Action Footer */
          .actions { background: #1a1523; border: 1px solid #4c1d95; padding: 24px; border-radius: 12px; display: flex; justify-content: space-between; align-items: center; }
          .btn { background: var(--p); color: white; text-decoration: none; padding: 12px 24px; border-radius: 8px; font-weight: 600; transition: transform 0.2s; }
          .btn:hover { transform: translateY(-2px); filter: brightness(1.1); }
          
          pre { background: #000; padding: 15px; border-radius: 8px; font-size: 0.8rem; color: #4ade80; overflow-x: auto; max-height: 300px; display: none; text-align: left; }
        </style>
      </head>
      <body>
        <div class="container">
          <h1>Admin Analytics</h1>
          <p class="subtitle">Scraper usage telemetry for Oli Tracker. Data persistent via Vercel KV.</p>
          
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

          <h2>Hourly Activity (Last 48 Hours)</h2>
          <table>
            <thead>
              <tr>
                <th style="width:160px">Time (UTC)</th>
                <th>Lookup</th>
                <th>Overlay</th>
                <th>Compare</th>
                <th>Cron (Auto)</th>
                <th>Manual (Btn)</th>
                <th>Fallback</th>
              </tr>
            </thead>
            <tbody>
              ${renderHourlyRows(stats)}
            </tbody>
          </table>

          ${stats.activeToday && stats.activeToday.length > 0 ? `
            <h2>Active Players Today <span style="color: var(--p); font-weight: 800; opacity: 0.9;">(${stats.activeToday.length})</span></h2>
            <div style="background: #0f0f0f; border: 1px solid var(--border); padding: 24px; border-radius: 12px; margin-bottom: 40px; display: flex; flex-wrap: wrap; gap: 12px; box-shadow: inset 0 2px 10px rgba(0,0,0,0.5);">
              ${stats.activeToday.sort().map(nick => `
                <div style="background: #1e1b26; padding: 10px 24px; border-radius: 50px; border: 1px solid #4a1d96; font-weight: 600; color: #e9d5ff; font-size:0.9rem; box-shadow: 0 4px 12px rgba(0,0,0,0.4); text-transform: capitalize;">
                  ${nick}
                </div>
              `).join('')}
            </div>
          ` : ''}

          ${stats.recentErrors && stats.recentErrors.length > 0 ? `
            <h2 style="color: #f87171;">Security Radar (Recent Scraper Blocks)</h2>
            <div style="background: rgba(127, 29, 29, 0.1); border: 1px solid rgba(248, 113, 113, 0.3); padding: 10px; border-radius: 12px; margin-bottom: 40px;">
              <table style="margin: 0; border: none;">
                <thead>
                  <tr style="background: transparent;">
                    <th style="color: #f87171; border:none; width: 150px;">Time (UTC)</th>
                    <th style="color: #f87171; border:none; width: 80px;">Code</th>
                    <th style="color: #f87171; border:none; width: 120px;">Target</th>
                    <th style="color: #f87171; border:none;">Message</th>
                  </tr>
                </thead>
                <tbody>
                  ${stats.recentErrors.map(err => `
                    <tr>
                      <td style="color: #fca5a5; font-size: 0.85rem; border-color: rgba(248, 113, 113, 0.1);">${new Date(err.time).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'})}h</td>
                      <td style="color: #f87171; font-weight: 800; border-color: rgba(248, 113, 113, 0.1);">${err.code}</td>
                      <td style="color: #fca5a5; border-color: rgba(248, 113, 113, 0.1);">${err.player}</td>
                      <td style="color: #fca5a5; font-size: 0.85rem; font-style: italic; border-color: rgba(248, 113, 113, 0.1);">${err.msg}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          ` : ''}

          <div class="actions">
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
            <pre id="raw-json" style="display:none; text-align:left; margin-top:20px;">${JSON.stringify(stats, null, 2)}</pre>
          </div>
        </div>
      </body>
    </html>
  `;
}

/**
 * Internal helper to render the table rows.
 */
function renderHourlyRows(stats) {
  const hourly = stats.hourly || {};
  const entries = Object.entries(hourly).reverse();

  if (entries.length === 0) {
    return '<tr><td colspan="7" style="text-align:center; padding: 40px; color:var(--sub);">No hourly data recorded yet.</td></tr>';
  }

  return entries.map(([time, sources]) => {
    // Human-friendly format: 2026-04-01_03 -> 01 Apr, 03:00h
    const [datePart, hourPart] = time.split('_');
    const [y, m, d] = datePart.split('-');
    const months = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
    const humanTime = `${d} ${months[parseInt(m) - 1]}, ${hourPart}:00h`;

    const getSrcData = (key) => {
      const data = sources[key] || {};
      const methods = Object.entries(data);
      if (methods.length === 0) return '-';

      // If only one method (usually 'player'), just show the number for a cleaner look
      if (methods.length === 1) {
        return `<span class="method-val"><b>${methods[0][1]}</b></span>`;
      }

      return methods.map(([m, c]) => `<span class="method-val">${m}: <b>${c}</b></span>`).join(' ');
    };

    // Special logic for separation
    const cronData = getSrcData('cron');
    const manualData = getSrcData('admin');

    const fallbackData = Object.entries(sources)
      .filter(([k]) => k.startsWith('fallback_') || k === 'boot')
      .map(([k, methods]) => {
        const mStr = Object.entries(methods).map(([m, c]) => `<span style="opacity:0.8">${m}: </span><b>${c}</b>`).join(' ');
        const label = k.replace('fallback_', '').toUpperCase();
        return `<div style="margin-bottom:6px; white-space:nowrap;"><span class="source-tag" style="background:#555">${label}</span> ${mStr}</div>`;
      }).join('') || '-';

    return `
      <tr>
        <td><strong>${humanTime}</strong></td>
        <td>${getSrcData('lookup')}</td>
        <td>${getSrcData('overlay')}</td>
        <td>${getSrcData('compare')}</td>
        <td style="color: #fbbf24">${cronData}</td>
        <td style="color: #c084fc">${manualData}</td>
        <td>${fallbackData}</td>
      </tr>
    `;
  }).join('');
}

module.exports = {
  renderDashboard
};
