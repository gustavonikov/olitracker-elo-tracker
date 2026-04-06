/**
 * adminDashboard.js — View responsible for rendering the Admin Dashboard HTML page.
 *
 * Extracted from adminService.js to separate view concerns from service logic.
 * adminService.js retains only getOverlayConfig() and updateOverlayConfig().
 */


// ─── Private helpers ────────────────────────────────────────────────────────

function renderHourlyRows(stats) {
  const hourly = stats.hourly || {};
  const sortedKeys = Object.keys(hourly).sort().reverse();

  if (sortedKeys.length === 0) {
    return '<tr><td colspan="9" style="text-align:center; padding: 40px; color:var(--sub);">No hourly data recorded yet.</td></tr>';
  }

  return sortedKeys.map(timeKey => {
    const sources = hourly[timeKey] || {};
    const total = Object.values(sources).reduce((a, b) => a + Number(b), 0);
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
        <td style="font-weight: 800; color:var(--p); border-left: 1px solid var(--border); background: rgba(139, 92, 246, 0.03);">${total}</td>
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

// ─── Public API ──────────────────────────────────────────────────────────────

/**
 * Renders the full Admin Dashboard HTML page.
 *
 * @param {Object} stats - Telemetry stats from statsService.getAllStats().
 * @param {string} secret - ADMIN_SECRET env variable.
 * @param {string} key - Key from the current request query string.
 * @param {Object} currentConfig - Overlay config from adminService.getOverlayConfig().
 * @param {number} [lockdownRemaining=0] - Remaining lockdown time in ms.
 * @returns {string} Full HTML page as a string.
 */
function renderDashboard(stats, secret, key, currentConfig, lockdownRemaining = 0) {
  const summary = stats.summary || {};
  const config = currentConfig || { min: 35000, max: 75000 };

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
            --input: #1f1f1f;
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
          
          /* Hide Number Spinners */
          input::-webkit-outer-spin-button,
          input::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
          input[type=number] { -moz-appearance: textfield; text-align: center; }
          
          /* User Badges */
          .user-grid { display: flex; flex-wrap: wrap; gap: 10px; }
          .user-badge { background: #1a1523; border: 1px solid #4c1d95; color: #e9d5ff; padding: 8px 18px; border-radius: 20px; font-size: 0.85rem; font-weight: 600; text-transform: capitalize; display: flex; align-items: center; gap: 8px; }
          .user-badge.radar { border-color: #10b981; color: #ecfdf5; background: rgba(5, 150, 105, 0.05); }
          
          .platform-indicator { font-size: 0.6rem; padding: 2px 5px; border-radius: 4px; color: white; font-weight: 800; text-transform: uppercase; }
          .p-twitch { background: #a855f7; box-shadow: 0 0 5px rgba(168, 85, 247, 0.4); }
          .p-tiktok { background: #ff0050; box-shadow: 0 0 5px rgba(255, 0, 80, 0.4); }
          .p-other { background: #525252; }
          
          /* Action Box */
          .box { background: var(--card); border: 1px solid var(--border); padding: 24px; border-radius: 12px; margin-bottom: 20px; }
          .box-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px; }
          .box-title { font-weight: 700; font-size: 1.1rem; }
          .box-desc { color: var(--sub); font-size: 0.85rem; }
          
          .config-row { display: flex; gap: 20px; margin-bottom: 15px; }
          .input-group { display: flex; flex-direction: column; gap: 6px; flex: 1; }
          .input-group label { font-size: 0.75rem; color: var(--sub); font-weight: 600; }
          input { background: var(--input); border: 1px solid var(--border); color: white; padding: 10px 14px; border-radius: 6px; font-size: 0.9rem; outline: none; }
          input:focus { border-color: var(--p); }

          .btn { 
            display: inline-flex;
            align-items: center;
            justify-content: center;
            background: linear-gradient(135deg, var(--p), #7c3ded); 
            color: white; 
            text-decoration: none; 
            padding: 0 24px; 
            border-radius: 12px; 
            font-weight: 700; 
            transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1); 
            border: none; 
            cursor: pointer; 
            box-shadow: 0 4px 15px rgba(139, 92, 246, 0.25);
            font-family: inherit;
            font-size: 0.9rem;
            height: 46px;
            box-sizing: border-box;
          }
          .btn:hover { transform: translateY(-1px); box-shadow: 0 6px 20px rgba(139, 92, 246, 0.35); filter: brightness(1.1); }
          .btn:active { transform: scale(0.97); }
          
          .btn-danger { 
            display: inline-flex;
            align-items: center;
            justify-content: center;
            background: linear-gradient(135deg, #f87171, #dc2626); 
            color: white; 
            padding: 0 20px; 
            border: none; 
            border-radius: 12px; 
            font-weight: 700; 
            cursor: pointer; 
            font-size: 0.85rem; 
            transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
            box-shadow: 0 4px 12px rgba(220, 38, 38, 0.2);
            height: 40px;
            box-sizing: border-box;
          }
          .btn-danger:hover { transform: translateY(-1px); box-shadow: 0 6px 18px rgba(220, 38, 38, 0.3); filter: brightness(1.05); }
          .btn-danger:active { transform: scale(0.97); }
          
          @keyframes pulse {
            0% { transform: scale(0.95); opacity: 0.5; }
            50% { transform: scale(1.05); opacity: 1; }
            100% { transform: scale(0.95); opacity: 0.5; }
          }
          
          pre { background: #000; padding: 15px; border-radius: 8px; font-size: 0.8rem; color: #4ade80; overflow-x: auto; max-height: 300px; display: none; margin-top: 20px; }
        </style>
        <link rel="stylesheet" href="/css/toast.css">
        <link rel="stylesheet" href="/css/modal.css">
        <script src="/js/components/analytics.js"></script>
      </head>
      <body>
        <div class="container">
            <header>
              <div style="display: flex; justify-content: space-between; align-items: flex-end;">
                <div>
                  <h1>Nikov Tracker Admin</h1>
                  <p class="subtitle">Scraper usage telemetry for Oli Tracker. Data persistent via Vercel KV.</p>
              </div>
              <div style="text-align: right">
                <span class="status-dot dot-success"></span>
                <span style="font-size: 0.8rem; color: var(--sub); font-weight: 600;">SERVER LIVE</span>
              </div>
            </div>
          </header>
          
          <div class="grid">
            <div class="card">
              <div class="card-label">Avg Scrapes/Day (All Time)</div>
              <div class="card-value">${summary.daily_avg || 0}</div>
            </div>
            <div class="card">
              <div class="card-label">Total Scrapes (Last 48h)</div>
              <div class="card-value">${summary.total_48h_scrapes || 0}</div>
            </div>
            <div class="card">
              <div class="card-label">Avg Scrapes/Hour (Last 48h)</div>
              <div class="card-value">${summary.avg_48h_hourly || 0}</div>
            </div>
            <div class="card" style="border-color: ${(stats.uniquePlayersCount || 0) > 1 ? 'var(--p)' : 'var(--border)'}">
              <div class="card-label" style="${(stats.uniquePlayersCount || 0) > 1 ? 'color:var(--p)' : ''}">Live Overlay Users</div>
              <div class="card-value">
                ${stats.uniquePlayersCount || 0} 
              </div>
              <div style="font-size:0.7rem; color:var(--sub); margin-top:5px;">
                Total instances: <b>${stats.concurrentCount || 0}</b> 
                ${(() => {
      const p = [];
      if (stats.concurrentBreakdown?.twitch > 0) p.push(`<b>${stats.concurrentBreakdown.twitch}</b> Twitch`);
      if (stats.concurrentBreakdown?.tiktok > 0) p.push(`<b>${stats.concurrentBreakdown.tiktok}</b> TikTok`);
      if (stats.concurrentBreakdown?.other > 0) p.push(`<b>${stats.concurrentBreakdown.other}</b> Other`);
      return p.length > 0 ? `<span style="opacity:0.8; margin-left: 5px;">(${p.join(', ')})</span>` : '';
    })()
    }
              </div>
              ${(stats.uniquePlayersCount || 0) > 1 ? `<div style="font-size:0.7rem; color:var(--text); margin-top:8px; background: rgba(139, 92, 246, 0.1); padding: 4px 8px; border-radius: 4px; display: inline-block;">🚦 Multiplier: <b>${(1 + (stats.uniquePlayersCount - 1) * (config.concurrencyStep || 0.3)).toFixed(2)}x</b></div>` : ''}
            </div>
          </div>

          <section>
            <h2>Activity Logs (Last 48 Hours - UTC Time)</h2>
            <div class="table-container">
              <table>
                <thead>
                  <tr>
                    <th style="width:140px">Time (UTC)</th>
                    <th>Lookup</th>
                    <th>Overlay</th>
                    <th>Compare</th>
                    <th>Cron (Auto)</th>
                    <th>Manual (Btn)</th>
                    <th>Boot</th>
                    <th>Auto-Sync</th>
                    <th>Other</th>
                    <th style="width:100px; color:var(--text); border-left: 1px solid var(--border); background: rgba(139, 92, 246, 0.03);">Total</th>
                  </tr>
                </thead>
                <tbody>
                  ${renderHourlyRows(stats)}
                </tbody>
                <tfoot style="background: rgba(139, 92, 246, 0.05); border-top: 1px solid var(--border); font-weight: 600;">
                  <!-- Row 1: Averages -->
                  <tr style="border-top: 2px solid var(--p);">
                    <td style="color: var(--p); font-size: 0.75rem; text-transform: uppercase; font-weight: 700; letter-spacing: 0.05em; padding: 12px 15px;">Hourly Avg</td>
                    <td style="color: var(--p); font-size: 1.1rem; font-weight: 700;">${summary.lookup_48h_avg || 0}<span style="font-size:0.7rem; opacity:0.8; margin-left:3px; font-weight:400;">/h</span></td>
                    <td style="color: var(--p); font-size: 1.1rem; font-weight: 700;">${summary.overlay_48h_avg || 0}<span style="font-size:0.7rem; opacity:0.8; margin-left:3px; font-weight:400;">/h</span></td>
                    <td colspan="7"></td>
                  </tr>
                  <!-- Row 2: Totals -->
                  <tr style="background: rgba(139, 92, 246, 0.03);">
                    <td style="color: var(--p); font-size: 0.75rem; text-transform: uppercase; font-weight: 700; letter-spacing: 0.05em; padding: 12px 15px;">Column Total</td>
                    <td style="color: var(--p); font-size: 1.1rem; font-weight: 700;">${summary.lookup_48h_total || 0}</td>
                    <td style="color: var(--p); font-size: 1.1rem; font-weight: 700;">${summary.overlay_48h_total || 0}</td>
                    <td colspan="7"></td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>

          <section>
            <h2>Overlay Management Center (Global)</h2>
            
            <!-- Real-time Active List (Integrated in Management Center) -->
            <div class="box" style="margin-bottom:20px; border-style: dashed; border-color: rgba(139, 92, 246, 0.3);">
              <div style="display: flex; align-items: center; gap: 10px; margin-bottom: 12px;">
                <span class="status-dot dot-success" style="animation: pulse 2s infinite"></span>
                <span style="font-size: 0.8rem; color: var(--p); font-weight: 800; text-transform: uppercase;">Real-time Sessions</span>
              </div>
              <div class="user-grid">
                ${(() => {
      const sessions = stats.concurrentBreakdown?.members || [];
      if (sessions.length === 0) return '<div style="color:var(--sub); font-size:0.85rem; font-style:italic">No active overlays found.</div>';

      const playerMap = {};
      sessions.forEach(s => {
        const [name, platform] = s.split(':');
        if (!name) return;
        const lowerName = name.toLowerCase();
        if (!playerMap[lowerName]) playerMap[lowerName] = { displayName: name, platforms: new Set() };
        playerMap[lowerName].platforms.add(platform.toLowerCase());
      });

      return Object.values(playerMap).map(player => `
                  <div class="user-badge" style="padding: 6px 14px; font-size: 0.75rem;">
                    ${player.displayName}
                    <div style="display: flex; gap: 4px;">
                      ${Array.from(player.platforms).map(p => `
                        <span class="platform-indicator p-${p === 'twitch' ? 'twitch' : p === 'tiktok' ? 'tiktok' : 'other'}">${p === 'twitch' ? 'TW' : p === 'tiktok' ? 'TT' : '??'}</span>
                      `).join('')}
                    </div>
                  </div>
                `).join('');
    })()}
              </div>
            </div>

            <div style="display: grid; grid-template-columns: 2fr 1.2fr; gap: 20px;">
              
              <!-- 1. Configuration Form -->
              <div class="box">
                <form action="/api/admin/update-config" method="POST">
                  <input type="hidden" name="key" value="${secret || key}">
                  <div class="box-header">
                    <div>
                      <div class="box-title">Dynamic Control Valve</div>
                      <div class="box-desc">Adjust the base randomized range and scaling sensitivity.</div>
                    </div>
                    <button type="submit" class="btn">Apply Rules</button>
                  </div>
                  <div class="config-row">
                    <div class="input-group">
                      <label>MIN INTERVAL (SEC)</label>
                      <input type="number" name="min" value="${Math.round(config.min / 1000)}" min="0" max="300">
                    </div>
                    <div class="input-group">
                      <label>MAX INTERVAL (SEC)</label>
                      <input type="number" name="max" value="${Math.round(config.max / 1000)}" min="10" max="600">
                    </div>
                    <div class="input-group">
                      <label>SCALING STEP (MULTIPLIER)</label>
                      <input type="text" name="step" value="${config.concurrencyStep || 0.3}" inputmode="decimal" placeholder="0.3">
                    </div>
                  </div>
                  <div class="input-group" style="margin-top: 10px;">
                    <label>Allowed Players (Overlay Access) - comma separated</label>
                    <input type="text" name="allowed" value="${(config.allowedPlayers || []).join(', ')}" placeholder="e.g. player1, player2">
                    <div class="box-desc" style="margin-top: 5px;">Names NOT in this list will be forced to hibernate (0 requests).</div>
                  </div>
                </form>
              </div>

              <!-- 2. Real-time Scaling Metrics -->
              <div class="box" style="background: rgba(139, 92, 246, 0.03);">
                <div class="box-title" style="margin-bottom:15px; color:var(--p); font-size:0.9rem; text-transform:uppercase; letter-spacing:0.05em;">Live Scaling Analytics</div>
                
                ${(() => {
      const N = stats.uniquePlayersCount || 0;
      const totalSessions = stats.concurrentCount || 0;
      const minB = Math.round(config.min / 1000);
      const maxB = Math.round(config.max / 1000);
      const step = config.concurrencyStep || 0.3;
      const mult = N > 1 ? (1 + (N - 1) * step) : 1;
      const effMin = Math.round(minB * mult);
      const effMax = Math.round(maxB * mult);
      const jitter = effMax - effMin;

      const stealthGap = config.stealthGap || 25;
      const risk = N > 1 ? (1 - Math.pow(1 - (stealthGap / (jitter || 1)), N - 1)) * 100 : 0;

      return `
                    <div style="display: flex; flex-direction: column; gap: 12px;">
                      <div style="display:flex; justify-content:space-between">
                        <span style="font-size:0.8rem; color:var(--sub)">Unique Players:</span>
                        <span style="font-weight:700; color:var(--text)">${N}</span>
                      </div>
                      <div style="display:flex; justify-content:space-between">
                        <span style="font-size:0.8rem; color:var(--sub)">Total Instances:</span>
                        <span style="font-weight:700; color:var(--sub)">${totalSessions}</span>
                      </div>
                      <div style="display:flex; justify-content:space-between; border-top: 1px solid var(--border); padding-top: 8px;">
                        <span style="font-size:0.8rem; color:var(--sub)">Current Multiplier:</span>
                        <span style="font-weight:700; color:${N > 1 ? 'var(--p)' : 'var(--text)'}">${mult.toFixed(2)}x</span>
                      </div>
                      <div style="display:flex; justify-content:space-between">
                        <span style="font-size:0.8rem; color:var(--sub)">Effective Range:</span>
                        <span style="font-weight:700; color:var(--text)">${effMin}s - ${effMax}s</span>
                      </div>
                      <div style="display:flex; justify-content:space-between">
                        <span style="font-size:0.8rem; color:var(--sub)">Window (Jitter):</span>
                        <span style="font-weight:700; color:var(--text)">${jitter}s</span>
                      </div>
                      <div style="display:flex; justify-content:space-between">
                        <span style="font-size:0.8rem; color:var(--sub); cursor:help;" title="Probability of triggering the Stealth Sequencer gap (${CONFIG.OVERLAY.STEALTH_GAP}s safety buffer) based on current randomization window.">Collision Risk (?):</span>
                        <span style="font-weight:700; color:${risk > 50 ? 'var(--danger)' : risk > 25 ? '#fbbf24' : 'var(--success)'}">${risk.toFixed(1)}%</span>
                      </div>
                    </div>`;
    })()}
              </div>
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
            <h2>Radar Active Players (Permanent VIPs) <span style="color: #10b981;">(${stats.trackedPlayers?.length || 0})</span></h2>
            <div class="user-grid">
              ${(stats.trackedPlayers || []).sort().map(nick => `
                <div class="user-badge radar">${nick}</div>
              `).join('')}
            </div>
          </section>

          <div class="box" style="background: #1a1523; border-color: #4c1d95; margin-bottom: 20px;">
            <div style="display: flex; justify-content: space-between; align-items: center;">
              <div>
                <div style="font-weight:700; font-size:1.1rem">Global Synchronization</div>
                <div style="color:var(--sub); font-size:0.85rem">Manually trigger a full rank refresh for the Top 100 leaderboard.</div>
              </div>
              <a href="/api/admin/refresh-leaderboard?key=${secret || key}&source=admin" class="btn">Push Master Refresh</a>
            </div>
          </div>

          <div class="box" style="background: rgba(52, 211, 153, 0.05); border-color: rgba(52, 211, 153, 0.3); margin-bottom: 20px;">
            <div style="display: flex; flex-direction: column; gap: 20px;">
              <div style="display: flex; justify-content: space-between; align-items: center;">
                <div>
                  <div style="font-weight:700; font-size:1.1rem; color:#34d399">Trigger History Sync (Daily Worker)</div>
                  <div style="color:var(--sub); font-size:0.85rem; margin-top:4px;">Manually runs the nightly sync for all tracked VIP players. Steals history silently.</div>
                </div>
                <button onclick="triggerSync('sync')" class="btn" style="background: linear-gradient(135deg, #10b981, #059669);">Push Force Sync</button>
              </div>
              <div style="border-top: 1px solid var(--border); padding-top: 20px; display: flex; justify-content: space-between; align-items: center;">
                <div>
                  <div style="font-weight:700; font-size:1rem; color:var(--text)">Migrate Active Users to VIP</div>
                  <div style="color:var(--sub); font-size:0.8rem">Finds users who played today and forcibly adds them to tracking list.</div>
                </div>
                <button onclick="triggerSync('bootstrap')" class="btn" style="background: rgba(16, 185, 129, 0.15); border: 1px solid rgba(16, 185, 129, 0.5); color: #10b981;">Run Bootstrap</button>
              </div>
            </div>
          </div>

          <section>
            ${lockdownRemaining > 0 ? `
            <div class="box" style="background: rgba(248,113,113,0.06); border-color: rgba(248,113,113,0.35); margin-bottom: 20px;">
              <div style="display: flex; justify-content: space-between; align-items: center;">
                <div>
                  <div style="font-weight:700; font-size:1.1rem; color:var(--danger);">⚠️ Lockdown Active</div>
                  <div style="color:var(--sub); font-size:0.85rem; margin-top: 4px;">Circuit breaker triggered. Scraping paused for ~${Math.ceil(lockdownRemaining / 60000)} more minute(s).</div>
                </div>
                <button onclick="resetLockdown()" class="btn-danger">Reset Lockdown</button>
              </div>
            </div>` : ''}
            ${renderSecurityRadar(stats)}
          </section>

          <section>
            <h2 style="border-bottom: 1px solid var(--border); padding-bottom: 10px;">Identity & Player Data Hub</h2>
            
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 20px;">
              <!-- 1. Identity Transfer (MIGRATION) -->
              <div class="box" style="margin-bottom:0; border-color: rgba(139, 92, 246, 0.3); border-style: dashed;">
                <div class="box-title" style="color:var(--p); margin-bottom: 4px;">Player Identity Hub</div>
                <div class="box-desc" style="margin-bottom: 20px;">Safe migration: Transfers ELO history, record, and radar status to a new nickname. <b style="color:var(--text)">Deletes old rastro.</b></div>
                
                <div class="input-group" style="margin-bottom:12px;">
                  <label>OLD NICKNAME</label>
                  <input type="text" id="migrateOld" placeholder="Current nick...">
                </div>
                <div class="input-group" style="margin-bottom:20px;">
                  <label>NEW NICKNAME</label>
                  <input type="text" id="migrateNew" placeholder="New nick to assume identity...">
                </div>
                <button onclick="handleMigrate()" class="btn" style="width:100%">Transfer Identity ➔</button>
              </div>

              <!-- 2. Individual Wipe -->
              <div class="box" style="margin-bottom:0; border: 1px solid rgba(248, 113, 113, 0.2); background: rgba(248, 113, 113, 0.02);">
                <div class="box-title" style="color:var(--danger); margin-bottom: 4px;">Wipe Player Data</div>
                <div class="box-desc" style="margin-bottom: 20px;">Permanently deletes history and Radar status for one nick. This action is irreversible.</div>
                
                <div class="input-group" style="margin-bottom:20px;">
                  <label>TARGET NICKNAME</label>
                  <input type="text" id="deleteNick" placeholder="Player nick..." style="border-color: rgba(248, 113, 113, 0.3);">
                </div>
                <div style="margin-top: auto;">
                  <button onclick="handleDelete()" class="btn-danger" style="width:100%; height: 46px; font-size: 0.9rem;">Permanent Wipe</button>
                </div>
              </div>
            </div>
          </section>

          <section>
            <h2 style="color: var(--danger); border-color: var(--danger);">Maintenance & Danger Zone</h2>
            <div class="box" style="border-color: rgba(248, 113, 113, 0.2);">
              <div style="display: flex; flex-direction: column; gap: 20px;">
                
                <div style="display: flex; justify-content: space-between; align-items: center;">
                  <div>
                    <div style="font-weight:700; font-size:1rem">Reset Seasonal Records</div>
                    <div style="color:var(--sub); font-size:0.8rem">Permanently delete all player average/peak stats from Redis. GG Season!</div>
                  </div>
                  <button onclick="confirmReset('season')" class="btn-danger">Purge Player Stats</button>
                </div>

                <div style="border-top: 1px solid var(--border); padding-top: 20px; display: flex; justify-content: space-between; align-items: center;">
                  <div>
                    <div style="font-weight:700; font-size:1rem">Clear Monthly Telemetry</div>
                    <div style="color:var(--sub); font-size:0.8rem">Resets all dashboard charts and "Average Scrapes/Day" metrics.</div>
                  </div>
                  <button onclick="confirmReset('telemetry')" class="btn-danger">Clear Analytics</button>
                </div>

              </div>
            </div>
          </section>

          <div style="margin-top: 60px; text-align: center; padding-bottom: 40px;">
            <button 
              onclick="const p=document.getElementById('raw-json'); p.style.display = p.style.display === 'block' ? 'none' : 'block';" 
              style="background:transparent; border:none; color:var(--sub); cursor:pointer; font-size:0.8rem; text-decoration:underline;"
            >Toggle Raw JSON Data</button>
            <pre id="raw-json">${JSON.stringify(stats, null, 2)}</pre>
          </div>
          
          <script src="/js/components/toast.js"></script>
          <script src="/js/components/modal.js"></script>
          <script>
            const adminKey = new URLSearchParams(window.location.search).get('key') || '';

            async function handleMigrate() {
              const oldName = document.getElementById('migrateOld').value.trim();
              const newName = document.getElementById('migrateNew').value.trim();
              if (!oldName || !newName) {
                if (window.Toast) return Toast.error('Both nicknames are required.');
                return alert('Both nicknames are required.');
              }

              Modal.show(
                'Confirm Identity Migration',
                'This will transfer all ELO history, record and radar status from "' + oldName + '" to "' + newName + '". DATA OF "' + oldName + '" WILL BE DELETED BY THE END.',
                async () => {
                  const res = await fetch('/api/admin/migrate-player', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + adminKey },
                    body: JSON.stringify({ oldName, newName })
                  });
                  if (res.ok) {
                    if (window.Toast) Toast.success('Identity migrated successfully! Reloading...');
                    setTimeout(() => location.reload(), 1500);
                  } else {
                    if (window.Toast) Toast.error('Migration failed. Check server logs.');
                  }
                }
              );
            }

            async function handleDelete() {
              const username = document.getElementById('deleteNick').value.trim();
              if (!username) {
                if (window.Toast) return Toast.error('Nickname required for wipe.');
                return alert('Nickname required for wipe.');
              }

              Modal.show(
                'Wipe Player Data',
                'Are you sure you want to PERMANENTLY delete all records and radar status for "' + username + '"? This cannot be undone.',
                async () => {
                  const res = await fetch('/api/admin/delete-player', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + adminKey },
                    body: JSON.stringify({ username })
                  });
                  if (res.ok) {
                    if (window.Toast) Toast.success('Player "' + username + '" wiped from system.');
                    setTimeout(() => location.reload(), 1500);
                  } else {
                    if (window.Toast) Toast.error('Delete failed. Unauthorized or Network error.');
                  }
                }
              );
            }

            // Convert ISO timestamps to local readable time in the table
            document.querySelectorAll('.time-cell').forEach(el => {
              const date = new Date(el.dataset.utc);
              if (date instanceof Date && !isNaN(date)) {
                const day = date.getUTCDate().toString().padStart(2, "0");
                const month = date.toLocaleString("en-US", { month: "short", timeZone: "UTC" });
                const hours = date.getUTCHours().toString().padStart(2, "0");
                el.textContent = month + " " + day + ", " + hours + ":00h";
              }
            });

            async function resetLockdown() {
              const params = new URLSearchParams(window.location.search);
              const key = params.get('key') || '';
              const res = await fetch('/api/admin/reset-lockdown', {
                method: 'POST',
                headers: { 'Authorization': 'Bearer ' + key }
              });
              if (res.ok) {
                if (window.trackTrackerEvent) window.trackTrackerEvent('admin_reset_lockdown', { is_admin: true });
                if (window.Toast) Toast.success('Lockdown cleared! Scraping resumed.', 4000);
                setTimeout(() => location.reload(), 1500);
              } else {
                if (window.Toast) Toast.error('Failed to reset lockdown.', 4000);
              }
            }

            async function triggerSync(type) {
              const params = new URLSearchParams(window.location.search);
              const key = params.get('key') || '';
              
              if (type === 'bootstrap') {
                if (window.Toast) Toast.success('Starting Bootstrap...', 2000);
                const res = await fetch('/api/admin/bootstrap-vips?key=' + encodeURIComponent(key), { method: 'POST' });
                if (res.ok) {
                   if (window.Toast) Toast.success('Bootstrap Complete! Reloading...', 4000);
                   setTimeout(() => location.reload(), 1500);
                } else {
                   if (window.Toast) Toast.error('Bootstrap failed.', 4000);
                }
                return;
              }
              
              if (type === 'sync') {
                if (window.Toast) Toast.success('Retrieving VIP list...', 2000);
                try {
                  const res = await fetch('/api/admin/sync-active-list?key=' + encodeURIComponent(key));
                  const data = await res.json();
                  const players = data.players || [];
                  
                  if (players.length === 0) {
                    if (window.Toast) Toast.error('No VIP players found.', 4000);
                    return;
                  }
                  
                  if (window.Toast) Toast.success(\`Starting manual sync for \${players.length} players. Do not close this tab!\`, 4000);
                  
                  let successCount = 0;
                  for (let i = 0; i < players.length; i++) {
                    const p = players[i];
                    if (window.Toast) Toast.success(\`[\${i+1}/\${players.length}] Syncing \${p}...\`, 2000);
                    
                    const fetchRes = await fetch('/api/elo/' + encodeURIComponent(p) + '?source=admin', {
                       headers: { 'Authorization': 'Bearer ' + key }
                    });
                    
                    if (fetchRes.ok) successCount++;
                    
                    if (i < players.length - 1) {
                      await new Promise(r => setTimeout(r, 4500)); // Delay like stealth
                    }
                  }
                  
                  if (window.Toast) Toast.success(\`Sync Complete! \${successCount}/\${players.length} successful.\`, 8000);
                } catch (err) {
                  if (window.Toast) Toast.error('Error during manual sync.', 4000);
                }
              }
            }

            async function confirmReset(type) {
              const msg = type === 'season' 
                ? 'ATTENTION: This will PERMANENTLY delete all player averages, peaks, and seasonal records from Redis. This cannot be undone. \\n\\nContinue with season purge?'
                : 'This will clear all telemetry charts and monthly totals. \\n\\nContinue with analytics reset?';
              
              if (!confirm(msg)) return;

              const params = new URLSearchParams(window.location.search);
              const key = params.get('key') || '';
              const endpoint = type === 'season' ? '/api/admin/reset-season' : '/api/admin/reset-telemetry';

              const res = await fetch(endpoint, {
                method: 'POST',
                headers: { 'Authorization': 'Bearer ' + key }
              });

              if (res.ok) {
                if (window.trackTrackerEvent) window.trackTrackerEvent('admin_purge_action', { type: type, is_admin: true });
                const data = await res.json();
                if (window.Toast) Toast.success(type === 'season' ? 'Purge complete! ' + data.deleted + ' profiles deleted.' : 'Analytics cleared!', 4000);
                setTimeout(() => location.reload(), 2000);
              } else {
                if (window.Toast) Toast.error('Failed to execute reset. Check master key.', 4000);
              }
            }

            // Trigger success toast if updated
            const params = new URLSearchParams(window.location.search);
            if (params.get('updated') === '1') {
              if (window.Toast) Toast.success("Overlay configuration updated successfully!", 4000);
            } else if (params.get('refreshed') === '1') {
              if (window.Toast) Toast.success("Global leaderboard refreshed successfully!", 4000);
            } else if (params.get('error')) {
              if (window.Toast) Toast.error("Operation Failed: " + params.get('error'), 6000);
            }

            if (params.get('updated') || params.get('refreshed')) {
              // Clean up URL without reload
              const cleanUrl = window.location.origin + window.location.pathname + "?key=" + encodeURIComponent(params.get('key'));
              window.history.replaceState({}, '', cleanUrl);
            }
          </script>
        </div>
      </body>
    </html>
  `;
}

module.exports = { renderDashboard };
