/**
 * adminDashboard.js — View responsible for rendering the Admin Dashboard HTML page.
 *
 * Extracted from adminService.js to separate view concerns from service logic.
 * adminService.js retains only getOverlayConfig() and updateOverlayConfig().
 *
 * Architecture: each page section is a standalone render function.
 * renderDashboard() is the compositor — it only wires sections together.
 * To reorder sections, change the call order inside renderDashboard().
 */

const CONFIG = require('../config/config');

// ─── Private helpers ─────────────────────────────────────────────────────────

function renderHourlyRows(stats) {
  const hourly = stats.hourly || {};
  const sortedKeys = Object.keys(hourly).sort().reverse();

  if (sortedKeys.length === 0) {
    return '<tr><td colspan="10" style="text-align:center; padding: 40px; color:var(--sub);">No hourly data recorded yet.</td></tr>';
  }

  return sortedKeys.map(timeKey => {
    const sources = hourly[timeKey] || {};

    // total of all sources' totals
    const grandTotal = Object.values(sources).reduce((a, b) => a + (Number(b.total) || 0), 0);

    const getVal = (key, forceHideBreakdown = false) => {
      const data = sources[key];
      if (!data || data.total === 0) return '<span style="color:#333">-</span>';

      const { total, api, scraper } = data;
      // Format: "Total (API/Scraper)" if we have breakdown data, else just "Total"
      const showBreakdown = !forceHideBreakdown && (api > 0 || scraper > 0);

      return `
        <div style="display:flex; flex-direction:column; gap:2px">
          <span class="method-val">${total}</span>
          ${showBreakdown ? `
            <span style="font-size:0.65rem; color:var(--sub); font-weight:600; opacity:0.8;">
              <span style="color:var(--success)">${api}</span> / <span style="color:${scraper > 0 ? 'var(--danger)' : 'var(--sub)'}">${scraper}</span>
            </span>
          ` : ''}
        </div>
      `;
    };

    return `
      <tr>
        <td class="time-cell" data-utc="${timeKey}"></td>
        <td>${getVal('Lookup')}</td>
        <td>${getVal('Overlay')}</td>
        <td>${getVal('Compare')}</td>
        <td style="color: #fbbf24">${getVal('Cron (Auto)', true)}</td>
        <td style="color: #c084fc">${getVal('Manual (Btn)')}</td>
        <td style="color: #60a5fa">${getVal('Boot')}</td>
        <td style="color: #34d399">${getVal('Auto-Sync')}</td>
        <td>${getVal('Other')}</td>
        <td style="font-weight: 800; color:var(--p); border-left: 1px solid var(--border); background: rgba(139, 92, 246, 0.03);">${grandTotal}</td>
      </tr>
    `;
  }).join('');
}

function renderSecurityShield(stats) {
  const errors = stats.recentErrors || [];

  if (errors.length === 0) {
    return `
      <div class="radar-card safe">
        <div class="radar-title">
          <span class="status-dot dot-success"></span>
          <h2 style="margin:0; border:none; padding:0;">Security Shield</h2>
        </div>
        <p style="margin:0; color:var(--success); font-weight:600; font-size:0.9rem;">Shield Active: No scraper blocks detected. All requests are healthy.</p>
      </div>
    `;
  }

  return `
    <div class="shield-card danger">
      <div class="shield-title">
        <span class="status-dot dot-danger"></span>
        <h2 style="margin:0; border:none; padding:0; color:var(--danger);">Security Shield (Incidents)</h2>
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

/**
 * Renders the platform breakdown string for the Live Overlay Users metric card.
 * Returns an inline span like "(2 Twitch, 1 TikTok)" or empty string.
 * @param {{ twitch?: number, tiktok?: number, other?: number }} breakdown
 * @returns {string}
 */
function renderConcurrentPlatforms(breakdown) {
  if (!breakdown) return '';
  const p = [];
  if (breakdown.twitch > 0) p.push(`<b>${breakdown.twitch}</b> Twitch`);
  if (breakdown.tiktok > 0) p.push(`<b>${breakdown.tiktok}</b> TikTok`);
  if (breakdown.youtube > 0) p.push(`<b>${breakdown.youtube}</b> YouTube`);
  if (breakdown.other > 0) p.push(`<b>${breakdown.other}</b> Other`);
  return p.length > 0 ? `<span style="opacity:0.8; margin-left: 5px;">(${p.join(', ')})</span>` : '';
}

// ─── Section renderers ────────────────────────────────────────────────────────

/**
 * § 1. Activity Logs — hourly scrape breakdown table (last 48h).
 */
function renderSectionActivityLogs(stats, summary) {
  return `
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
                  <tr style="border-top: 2px solid var(--p);">
                    <td style="color: var(--p); font-size: 0.75rem; text-transform: uppercase; font-weight: 700; letter-spacing: 0.05em; padding: 12px 15px;">Hourly Avg</td>
                    <td style="color: var(--p); font-size: 1.1rem; font-weight: 700;">${summary.lookup_48h_avg || 0}<span style="font-size:0.7rem; opacity:0.8; margin-left:3px; font-weight:400;">/h</span></td>
                    <td style="color: var(--p); font-size: 1.1rem; font-weight: 700;">${summary.overlay_48h_avg || 0}<span style="font-size:0.7rem; opacity:0.8; margin-left:3px; font-weight:400;">/h</span></td>
                    <td colspan="7"></td>
                  </tr>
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
  `;
}

/**
 * § 2. Security & User Management — accounts table + identity hub + wipe + lockdown + security shield.
 * @param {Array} users
 * @param {Object} stats
 * @param {number} lockdownRemaining - ms remaining in lockdown (0 = no lockdown)
 */
function renderSectionSecurityUsers(users, stats, lockdownRemaining) {
  return `
          <section>
            <h2>Security &amp; User Management</h2>
            <div class="box">
              <div class="box-header">
                <div>
                  <div class="box-title">Registered Access Accounts</div>
                  <div class="box-desc">Manage colleagues and partners. Root account <b>nikov</b> cannot be deleted.</div>
                </div>
                <button onclick="showCreateUserModal()" class="btn btn-primary btn-md">+ Create User</button>
              </div>
              <div class="table-container">
                <table>
                  <thead>
                    <tr>
                      <th>Username</th>
                      <th>Linked Player</th>
                      <th>Role</th>
                      <th style="width: 140px;">Last Check-in</th>
                      <th>Created</th>
                      <th style="text-align: right;">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${users.map(u => `
                      <tr>
                        <td style="font-weight: 700;">${u.displayUsername || u.username}</td>
                        <td style="color: var(--p); font-weight: 600;">${u.playerName || '-'}</td>
                        <td>
                          <span style="padding: 2px 8px; border-radius: 4px; font-size: 0.7rem; background: ${u.role === 'admin' ? 'rgba(139, 92, 246, 0.2)' : 'rgba(163, 163, 163, 0.1)'}; color: ${u.role === 'admin' ? 'var(--p)' : 'var(--sub)'}">
                            ${u.role.toUpperCase() === 'VIEWER' ? 'PLAYER' : u.role.toUpperCase()}
                          </span>
                        </td>
                        <td style="color: var(--sub); font-size: 0.85rem; font-weight: 600;">
                          ${u.lastActivity ? new Date(u.lastActivity).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '<span style="opacity: 0.4;">-</span>'}
                        </td>
                        <td style="color: var(--sub); font-size: 0.8rem;">${new Date(u.createdAt).toLocaleDateString()}</td>
                        <td style="text-align: right; display: flex; justify-content: flex-end; align-items: center; gap: 8px;">
                          <div style="min-width: 70px; display: flex; justify-content: flex-end;">
                            <button onclick="handleEditUserPlayer('${u.username}', '${u.playerName || ''}')" class="btn btn-secondary btn-sm btn-fill">Edit</button>
                          </div>
                          <div style="min-width: 82px; display: flex; justify-content: flex-end;">
                            ${u.username !== 'nikov' ? `
                              <button onclick="handleDeleteUser('${u.username}')" class="btn btn-danger btn-sm btn-fill">Delete</button>
                            ` : '<span style="color: var(--sub); font-style: italic; font-size: 0.75rem; height: 28px; padding: 0 12px; display: inline-flex; align-items: center; justify-content: center; width: 100%;">Protected</span>'}
                          </div>
                        </td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
            </div>

            <!-- Player Identity Hub + Wipe Player Data -->
            <div class="admin-security-grid">
              <!-- Identity Transfer -->
              <div class="box" style="margin-bottom:0; border-color: rgba(139, 92, 246, 0.3); border-style: dashed;">
                <div class="box-title" style="color:var(--p); margin-bottom: 4px;">Player Identity Hub</div>
                <div class="box-desc" style="margin-bottom: 20px;">Safe migration: Transfers ELO history, records, and sync status to a new username. <b style="color:var(--text)">Deletes old breadcrumbs.</b></div>
                <div class="input-group" style="margin-bottom:12px;">
                  <label>OLD USERNAME</label>
                  <input type="text" id="migrateOld" placeholder="Current username...">
                </div>
                <div class="input-group" style="margin-bottom:20px;">
                  <label>NEW USERNAME</label>
                  <input type="text" id="migrateNew" placeholder="New username to assume identity...">
                </div>
                <button onclick="handleMigrate()" class="btn btn-primary btn-lg btn-fill">Transfer Identity ➔</button>
              </div>
              <!-- Individual Wipe -->
              <div class="box" style="margin-bottom:0; border: 1px solid rgba(248, 113, 113, 0.2); background: rgba(248, 113, 113, 0.02);">
                <div class="box-title" style="color:var(--danger); margin-bottom: 4px;">Wipe Player Data</div>
                <div class="box-desc" style="margin-bottom: 20px;">Permanently deletes history and tracking sync for one username. This action is irreversible.</div>
                <div class="input-group" style="margin-bottom:20px;">
                  <label>TARGET USERNAME</label>
                  <input type="text" id="deleteUsername" placeholder="Player username..." style="border-color: rgba(248, 113, 113, 0.3);">
                </div>
                <div style="margin-top: auto;">
                  <button onclick="handleDelete()" class="btn btn-danger btn-lg btn-fill">Permanent Wipe</button>
                </div>
              </div>
            </div>

            <!-- Lockdown Alert (conditional) + Security Shield -->
            <div style="margin-top: 20px;">
              ${lockdownRemaining > 0 ? `
              <div class="box" style="background: rgba(248,113,113,0.06); border-color: rgba(248,113,113,0.35); margin-bottom: 20px;">
                <div style="display: flex; justify-content: space-between; align-items: center;">
                  <div>
                    <div style="font-weight:700; font-size:1.1rem; color:var(--danger);">⚠️ Lockdown Active</div>
                    <div style="color:var(--sub); font-size:0.85rem; margin-top: 4px;">Circuit breaker triggered. Scraping paused for ~${Math.ceil(lockdownRemaining / 60000)} more minute(s).</div>
                  </div>
                  <button onclick="resetLockdown()" class="btn btn-danger btn-md">Reset Lockdown</button>
                </div>
              </div>` : ''}
              ${renderSecurityShield(stats)}
            </div>
          </section>
  `;
}

/**
 * § 3. Overlay Management Center — real-time sessions, two-valve config, live scaling analytics.
 */
function renderSectionOverlayManagement(stats, config, secret) {
  const N = stats.uniquePlayersCount || 0;
  const totalSessions = stats.concurrentCount || 0;
  const apiMin = Math.round((config.api?.min ?? 8000) / 1000);
  const apiMax = Math.round((config.api?.max ?? 30000) / 1000);
  const scraperMin = Math.round((config.scraper?.min ?? 30000) / 1000);
  const scraperMax = Math.round((config.scraper?.max ?? 110000) / 1000);
  const apiStep = config.api?.step ?? config.concurrencyStep ?? 0.25;
  const scraperStep = config.scraper?.step ?? config.concurrencyStep ?? 0.3;
  const apiMult = N > 1 ? (1 + (N - 1) * apiStep) : 1;
  const scraperMult = N > 1 ? (1 + (N - 1) * scraperStep) : 1;
  const effApiMin = Math.round(apiMin * apiMult);
  const effApiMax = Math.round(apiMax * apiMult);
  const effScraperMin = Math.round(scraperMin * scraperMult);
  const effScraperMax = Math.round(scraperMax * scraperMult);

  const apiJitter = effApiMax - effApiMin;
  const scraperJitter = effScraperMax - effScraperMin;

  // Stealth gaps (canonical source: config.js)
  const apiGap = CONFIG.SCRAPER.API_MIN_GAP;
  const scraperGap = CONFIG.SCRAPER.SCRAPER_MIN_GAP;

  const calculateRisk = (gap, jitter, players) => {
    if (players <= 1 || jitter <= 0) return 0;
    if (jitter <= gap) return 100; // Jitter window smaller than safety gap = guaranteed collision
    const r = (1 - Math.pow(1 - (gap / jitter), players - 1)) * 100;
    return Math.min(100, Math.max(0, r));
  };

  const apiRisk = calculateRisk(apiGap, apiJitter, N);
  const scraperRisk = calculateRisk(scraperGap, scraperJitter, N);

  const sessions = stats.concurrentBreakdown?.members || [];
  let sessionBadges;
  if (sessions.length === 0) {
    sessionBadges = '<div style="color:var(--sub); font-size:0.85rem; font-style:italic">No active overlays found.</div>';
  } else {
    const playerMap = {};
    sessions.forEach(s => {
      const [name, platform] = s.split(':');
      if (!name) return;
      const lowerName = name.toLowerCase();
      if (!playerMap[lowerName]) playerMap[lowerName] = { displayName: name, platforms: new Set() };
      playerMap[lowerName].platforms.add(platform.toLowerCase());
    });
    sessionBadges = Object.values(playerMap).map(player => `
                  <div class="user-badge" style="padding: 6px 14px; font-size: 0.75rem;">
                    ${player.displayName}
                    <div style="display: flex; gap: 4px;">
                      ${Array.from(player.platforms).map(p => `
                        <span class="platform-indicator p-${p === 'twitch' ? 'twitch' : p === 'tiktok' ? 'tiktok' : p === 'youtube' ? 'youtube' : 'other'}">${p === 'twitch' ? 'TW' : p === 'tiktok' ? 'TT' : p === 'youtube' ? 'YT' : '??'}</span>
                      `).join('')}
                    </div>
                  </div>
                `).join('');
  }

  return `
          <section>
            <h2>Overlay Management Center (Global)</h2>

            <!-- Real-time Active List (Integrated in Management Center) -->
            <div class="box" style="margin-bottom:20px; border-style: dashed; border-color: rgba(139, 92, 246, 0.3);">
              <div style="display: flex; align-items: center; gap: 10px; margin-bottom: 12px;">
                <span class="status-dot dot-success" style="animation: pulse 2s infinite"></span>
                <span style="font-size: 0.8rem; color: var(--p); font-weight: 800; text-transform: uppercase;">Real-time Sessions</span>
              </div>
              <div class="user-grid">
                ${sessionBadges}
              </div>
            </div>

            <div class="admin-valve-grid">

              <!-- 1. Two-Valve Configuration Form -->
              <div class="box">
                <form action="/api/admin/update-config" method="POST">
                  <input type="hidden" name="key" value="${secret}">
                  <div class="box-header">
                    <div>
                      <div class="box-title">Two-Valve Control System</div>
                      <div class="box-desc">Configure API and Scraper polling valves independently.</div>
                    </div>
                    <button type="submit" class="btn btn-primary btn-md">Apply Rules</button>
                  </div>
                  <div style="font-size: 0.7rem; color: var(--p); font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 8px;">🚀 API Valve (Oli Tracker JSON)</div>
                  <div class="config-row">
                    <div class="input-group">
                      <label>API MIN (SEC)</label>
                      <input type="number" name="apiMin" value="${Math.round((config.api?.min ?? 8000) / 1000)}" min="0" max="120">
                    </div>
                    <div class="input-group">
                      <label>API MAX (SEC)</label>
                      <input type="number" name="apiMax" value="${Math.round((config.api?.max ?? 30000) / 1000)}" min="8" max="300">
                    </div>
                    <div class="input-group">
                      <label>API STEP</label>
                      <input type="text" name="apiStep" value="${config.api?.step ?? 0.3}" inputmode="decimal" placeholder="0.3">
                    </div>
                  </div>
                  <div style="font-size: 0.7rem; color: #f87171; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; margin: 12px 0 8px;">🛡️ Scraper Valve (HTML Fallback)</div>
                  <div class="config-row">
                    <div class="input-group">
                      <label>SCRAPER MIN (SEC)</label>
                      <input type="number" name="scraperMin" value="${Math.round((config.scraper?.min ?? 30000) / 1000)}" min="8" max="300">
                    </div>
                    <div class="input-group">
                      <label>SCRAPER MAX (SEC)</label>
                      <input type="number" name="scraperMax" value="${Math.round((config.scraper?.max ?? 110000) / 1000)}" min="10" max="600">
                    </div>
                    <div class="input-group">
                      <label>SCRAPER STEP</label>
                      <input type="text" name="scraperStep" value="${config.scraper?.step ?? 0.3}" inputmode="decimal" placeholder="0.3">
                    </div>
                  </div>
                  <div class="input-group" style="margin-top: 10px;">
                    <label>Allowed Players (Overlay Access) - comma separated</label>
                    <input type="text" name="allowed" value="${(config.allowedPlayers || []).join(', ')}" placeholder="e.g. player1, player2">
                    <div class="box-desc" style="margin-top: 5px;">Names NOT in this list will be forced to hibernate (0 requests). Set API Min=0 to activate global kill-switch.</div>
                  </div>
                  <div class="input-group" style="margin-top: 10px;">
                    <label>Hibernated Players (Force Sleep) - comma separated</label>
                    <input type="text" name="hibernated" value="${(config.hibernatedPlayers || []).join(', ')}" placeholder="e.g. player3, player4">
                    <div class="box-desc" style="margin-top: 5px;">Players on this list are force-hibernated indefinitely (10min polling) until manually removed. Admins are exempt.</div>
                  </div>
                </form>
              </div>

              <!-- 2. Live Scaling Analytics -->
              <div class="box" style="background: rgba(139, 92, 246, 0.03);">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 15px;">
                  <div class="box-title" style="margin-bottom:0; color:var(--p); font-size:0.9rem; text-transform:uppercase; letter-spacing:0.05em;">Live Scaling Analytics</div>
                  ${config.api?.min === 0 ? `
                    <div style="background: rgba(245, 158, 11, 0.15); color: #f59e0b; padding: 4px 10px; border-radius: 6px; font-size: 0.65rem; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; border: 1px solid rgba(245, 158, 11, 0.3); display: flex; align-items: center; gap: 6px; box-shadow: 0 0 15px rgba(245, 158, 11, 0.1);">
                      <span style="display: inline-block; width: 6px; height: 6px; background: #f59e0b; border-radius: 50%; box-shadow: 0 0 8px #f59e0b; animation: pulse 1.5s infinite;"></span>
                      ⚠️ Hibernation Active
                    </div>
                  ` : ''}
                  ${(config.hibernatedPlayers || []).length > 0 ? `
                    <div style="background: rgba(251, 191, 36, 0.1); color: #fbbf24; padding: 4px 10px; border-radius: 6px; font-size: 0.65rem; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; border: 1px solid rgba(251, 191, 36, 0.25); display: flex; align-items: center; gap: 6px;">
                      <span style="display: inline-block; width: 6px; height: 6px; background: #fbbf24; border-radius: 50%;"></span>
                      💤 ${config.hibernatedPlayers.length} Hibernated
                    </div>
                  ` : ''}
                </div>
                <div style="display: flex; flex-direction: column; gap: 12px;">
                  <!-- Global Stats -->
                  <div style="display:flex; justify-content:space-between">
                    <span style="font-size:0.8rem; color:var(--sub)">Unique Players:</span>
                    <span style="font-weight:700; color:var(--text)">${N}</span>
                  </div>
                  <div style="display:flex; justify-content:space-between; border-bottom: 1px solid var(--border); padding-bottom: 8px; margin-bottom: 4px;">
                    <span style="font-size:0.8rem; color:var(--sub)">Total Instances:</span>
                    <span style="font-weight:700; color:var(--sub)">${totalSessions}</span>
                  </div>

                  <!-- API Section -->
                  <div style="display:flex; justify-content:space-between">
                    <span style="font-size:0.8rem; color:var(--p)">🚀 API Valve:</span>
                    <span style="font-weight:700; color:var(--text)">${effApiMin}s – ${effApiMax}s</span>
                  </div>
                  <div style="display:flex; justify-content:space-between">
                    <span style="font-size:0.8rem; color:var(--sub)">↳ Multiplier:</span>
                    <span style="font-weight:700; color:${N > 1 ? 'var(--p)' : 'var(--sub)'}">${apiMult.toFixed(2)}x</span>
                  </div>
                  <div style="display:flex; justify-content:space-between">
                    <span style="font-size:0.8rem; color:var(--sub)">API Jitter Window:</span>
                    <span style="font-weight:700; color:var(--text)">${apiJitter}s</span>
                  </div>
                  <div style="display:flex; justify-content:space-between; border-bottom: 1px solid var(--border); padding-bottom: 8px; margin-bottom: 4px;">
                    <span style="font-size:0.8rem; color:var(--sub); cursor:help;" title="Probability of two API calls firing within the ${apiGap}s safety buffer, based on API Valve jitter window.">🎯 API Collision Risk (?):</span>
                    <span style="font-weight:700; color:${apiRisk > 50 ? 'var(--danger)' : apiRisk > 25 ? '#fbbf24' : 'var(--success)'}">${apiRisk.toFixed(1)}%</span>
                  </div>

                  <!-- Scraper Section -->
                  <div style="display:flex; justify-content:space-between">
                    <span style="font-size:0.8rem; color:#f87171">🛡️ Scraper Valve:</span>
                    <span style="font-weight:700; color:var(--text)">${effScraperMin}s – ${effScraperMax}s</span>
                  </div>
                  <div style="display:flex; justify-content:space-between">
                    <span style="font-size:0.8rem; color:var(--sub)">↳ Multiplier:</span>
                    <span style="font-weight:700; color:${N > 1 ? '#f87171' : 'var(--sub)'}">${scraperMult.toFixed(2)}x</span>
                  </div>
                  <div style="display:flex; justify-content:space-between">
                    <span style="font-size:0.8rem; color:var(--sub)">Scraper Jitter Window:</span>
                    <span style="font-weight:700; color:var(--text)">${scraperJitter}s</span>
                  </div>
                  <div style="display:flex; justify-content:space-between">
                    <span style="font-size:0.8rem; color:var(--sub); cursor:help;" title="Probability of two scrapers firing within the ${scraperGap}s safety buffer, based on Scraper Valve jitter window.">🎯 Scraper Collision Risk (?):</span>
                    <span style="font-weight:700; color:${scraperRisk > 50 ? 'var(--danger)' : scraperRisk > 25 ? '#fbbf24' : 'var(--success)'}">${scraperRisk.toFixed(1)}%</span>
                  </div>
                </div>
              </div>
            </div>

            <div style="margin-top: 28px;">
              <div style="font-size:0.75rem; font-weight:700; text-transform:uppercase; letter-spacing:0.08em; color:var(--sub); margin-bottom:12px; border-left: 3px solid var(--p); padding-left: 10px;">
                Searched Players (Last 48h) <span style="color:var(--p); font-weight:800;">(${stats.activeToday?.length || 0})</span>
              </div>
              <div class="user-grid">
                ${(stats.activeToday || []).sort().map(username => `
                  <div class="user-badge">${username}</div>
                `).join('')}
              </div>
            </div>
          </section>
  `;
}

/**
 * § 6. Admin Operations — unified section: leaderboard + system ops + migration + player management.
 * Single neutral box with uppercase subsection labels for a consistent, scannable layout.
 */
function renderSectionAdminOperations(_config, _secret) {
  return `
          <section>
            <h2>Admin Operations</h2>
            <div class="box">
              <div style="display: flex; flex-direction: column; gap: 0;">

                <!-- ─── LEADERBOARD ─── -->
                <div style="padding-bottom: 16px;">
                  <div style="font-size:0.7rem; font-weight:700; text-transform:uppercase; letter-spacing:0.1em; color:var(--sub); margin-bottom: 14px;">Leaderboard</div>
                  <div class="admin-ops-row">
                    <div>
                      <div style="font-weight:700; font-size:1rem; color:var(--text);">Global Synchronization</div>
                      <div style="color:var(--sub); font-size:0.8rem; margin-top:2px;">Manually trigger a full rank refresh for the Battle Royale leaderboard.</div>
                    </div>
                    <button onclick="pushLeaderboardRefresh('br')" class="btn btn-primary btn-md btn-list">Push Master Refresh</button>
                  </div>
                  <div class="admin-ops-row" style="margin-top: 14px;">
                    <div>
                      <div style="font-weight:700; font-size:1rem; color:var(--text);">Reload Synchronization</div>
                      <div style="color:var(--sub); font-size:0.8rem; margin-top:2px;">Manually trigger a full rank refresh for the Ranked Reload leaderboard.</div>
                    </div>
                    <button onclick="pushLeaderboardRefresh('reload')" class="btn btn-primary btn-md btn-list">Push Reload Refresh</button>
                  </div>
                </div>

                <!-- ─── SYSTEM OPERATIONS ─── -->
                <div style="border-top: 1px solid var(--border); padding-top: 16px; padding-bottom: 16px;">
                  <div style="font-size:0.7rem; font-weight:700; text-transform:uppercase; letter-spacing:0.1em; color:var(--sub); margin-bottom: 14px;">System Operations</div>
                  <div class="admin-ops-row">
                    <div>
                      <div style="font-weight:700; font-size:1rem; color:var(--text)">Trigger History Sync (Daily Worker)</div>
                      <div style="color:var(--sub); font-size:0.8rem; margin-top:2px;">Manually runs the nightly sync for all tracked players. Steals history silently.</div>
                    </div>
                    <button onclick="triggerSync('sync')" class="btn btn-primary btn-md btn-list">Push Force Sync</button>
                  </div>
                </div>

                <!-- ─── MIGRATION TOOLS ─── -->
                <div style="border-top: 1px solid var(--border); padding-top: 16px; padding-bottom: 16px;">
                  <div style="font-size:0.7rem; font-weight:700; text-transform:uppercase; letter-spacing:0.1em; color:var(--sub); margin-bottom: 14px;">Migration Tools</div>
                  <div class="admin-ops-row">
                    <div style="flex: 1;">
                      <div style="font-weight:700; font-size:1rem; color:var(--text)">Seed Epic IDs</div>
                      <div style="color:var(--sub); font-size:0.8rem; margin-top:2px;">Resolves and persists Epic IDs for all registered players without one. Safe to run multiple times.</div>
                    </div>
                    <button onclick="seedEpicIds()" class="btn btn-primary btn-md btn-list">Seed Epic IDs</button>
                  </div>
                </div>

                <!-- ─── PLAYER MANAGEMENT ─── -->
                <div style="border-top: 1px solid var(--border); padding-top: 16px;">
                  <div style="font-size:0.7rem; font-weight:700; text-transform:uppercase; letter-spacing:0.1em; color:var(--sub); margin-bottom: 14px;">Player Management</div>
                  <div class="admin-ops-row">
                    <div style="flex: 1;">
                      <div style="font-weight:700; font-size:1rem; color:var(--text)">Add to Automated Sync List</div>
                      <div style="color:var(--sub); font-size:0.8rem; margin-top:2px;">Manually add a player to the background sync cycle (Bypasses account requirement).</div>
                    </div>
                    <div class="admin-ops-input-row">
                      <input type="text" id="syncPlayerName" placeholder="Player username..." style="width: 200px;">
                      <button onclick="handleAddToSync()" class="btn btn-primary btn-md btn-list">Add Member</button>
                    </div>
                  </div>
                </div>

              </div>
            </div>
          </section>
  `;
}

/**
 * § 9. Maintenance & Danger Zone — destructive seasonal/telemetry resets.
 */
function renderSectionDangerZone() {
  return `
          <section>
            <h2 style="color: var(--danger); border-color: var(--danger);">Maintenance &amp; Danger Zone</h2>
            <div class="box" style="border-color: rgba(248, 113, 113, 0.2);">
              <div style="display: flex; flex-direction: column; gap: 20px;">

                <div class="admin-ops-row">
                  <div style="flex: 1;">
                    <div style="font-weight:700; font-size:1rem">Start New Season</div>
                    <div style="color:var(--sub); font-size:0.8rem; margin-top: 2px;">Archives all active player stats under the given suffix, then initializes fresh empty profiles for all tracked players. The overlay will start from zero next sync.</div>
                  </div>
                  <div class="admin-ops-input-row">
                    <input type="text" id="seasonSuffix" placeholder="e.g. c7s2" style="width: 120px; text-transform: lowercase;" oninput="this.value=this.value.toLowerCase()">
                    <button onclick="confirmRollSeason()" class="btn btn-danger btn-md btn-list">Roll Season</button>
                  </div>
                </div>

                <div class="admin-ops-row" style="border-top: 1px solid var(--border); padding-top: 20px;">
                  <div>
                    <div style="font-weight:700; font-size:1rem">Clear Monthly Telemetry</div>
                    <div style="color:var(--sub); font-size:0.8rem">Resets all dashboard charts and &quot;Average Hits/Day&quot; metrics.</div>
                  </div>
                  <button onclick="confirmReset('telemetry')" class="btn btn-danger btn-md btn-list">Clear Analytics</button>
                </div>

              </div>
            </div>
          </section>
  `;
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Renders the full Admin Dashboard HTML page.
 *
 * @param {Object} stats - Telemetry stats from statsService.getAllStats().
 * @param {string} secret - ADMIN_SECRET env variable.
 * @param {string} currentUser - Logged-in admin username.
 * @param {Object} currentConfig - Overlay config from adminService.getOverlayConfig().
 * @param {number} [lockdownRemaining=0] - Remaining lockdown time in ms.
 * @param {Array} [users=[]] - List of registered users.
 * @returns {string} Full HTML page as a string.
 */
function renderDashboard(stats, secret, currentUser, currentConfig, lockdownRemaining = 0, users = []) {
  const summary = stats.summary || {};
  const config = currentConfig || { api: { min: 35000, max: 75000, step: 0.3 }, scraper: { min: 30000, max: 110000, step: 0.3 }, allowedPlayers: [], concurrencyStep: 0.3 };

  return `
    <!DOCTYPE html>
    <html lang="en">
      <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Nikov's Tracker - Admin Analytics</title>
        <link rel="icon" type="image/png" href="/favicon.png">
        <link rel="stylesheet" href="/css/base.css">
        <link rel="stylesheet" href="/css/components.css">
        <link rel="stylesheet" href="/css/components/buttons.css">
        <link rel="stylesheet" href="/css/components/modal.css">
        <link rel="stylesheet" href="/css/toast.css">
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
          
          /* Shield from base.css aggressive styles */
          body { 
            font-family: 'Outfit', -apple-system, system-ui, sans-serif; 
            background: var(--bg) !important; 
            background-image: none !important;
            color: var(--text); 
            padding: 40px !important; 
            line-height: 1.5; 
            margin: 0; 
            overflow-y: auto !important;
          }
          body::before, body::after { display: none !important; }

          .admin-viewport { 
            max-width: 1210px !important; 
            margin: 0 auto !important; 
            display: block !important; 
            text-align: left !important; 
            position: relative;
            z-index: 10;
          }
          
          .admin-header { 
            display: grid !important; 
            grid-template-columns: 1fr auto 1fr;
            align-items: center !important; 
            margin-bottom: 40px; 
            width: 100%;
            gap: 20px;
          }
          
          .header-left { display: flex; flex-direction: column; }
          .header-right { display: flex; align-items: center; justify-content: flex-end; gap: 24px; }
          .header-center { display: flex; justify-content: center; align-items: center; }
          
          .admin-logo {
            max-height: 48px;
            width: auto;
            transition: transform 0.3s cubic-bezier(0.4, 0, 0.2, 1), filter 0.3s ease;
            filter: drop-shadow(0 0 12px rgba(139, 92, 246, 0.2));
          }
          .admin-logo:hover {
            transform: scale(1.08);
            filter: drop-shadow(0 0 20px rgba(139, 92, 246, 0.4));
          }

          .admin-header h1 { color: var(--p); font-size: 1.8rem; margin: 0 0 4px; font-weight: 800; background: none; -webkit-text-fill-color: initial; }
          .admin-header .subtitle { color: var(--sub); font-size: 0.85rem; margin: 0; }

          .admin-stats-grid { 
            display: grid !important; 
            grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)) !important; 
            gap: 20px; 
            margin-bottom: 40px; 
            width: 100%;
          }
          
          .admin-metric-card { 
            background: var(--card); 
            padding: 24px; 
            border-radius: 12px; 
            border: 1px solid var(--border); 
            box-shadow: 0 4px 12px rgba(0,0,0,0.5); 
          }
          .card-label { font-size: 0.8rem; color: var(--sub); text-transform: uppercase; letter-spacing: 0.05em; font-weight: 600; margin-bottom: 8px; }
          .card-value { font-size: 2.2rem; font-weight: 700; color: var(--p); }
          
          section { margin-bottom: 40px; width: 100%; }
          h2 { font-size: 1.2rem; margin: 0 0 16px; border-left: 4px solid var(--p); padding-left: 12px; font-weight: 700; color: var(--text); text-align: left !important; }
          
          .table-container { background: var(--card); border-radius: 12px; overflow: hidden; border: 1px solid var(--border); box-shadow: 0 4px 20px rgba(0,0,0,0.3); width: 100%; }
          table { width: 100%; border-collapse: collapse; }
          th { background: #1c1c1c; text-align: left; padding: 14px 20px; font-size: 0.75rem; color: var(--sub); text-transform: uppercase; letter-spacing: 0.05em; border-bottom: 1px solid var(--border); }
          td { padding: 14px 20px; border-bottom: 1px solid var(--border); font-size: 0.85rem; font-variant-numeric: tabular-nums; color: var(--text); }
          tr:last-child td { border-bottom: none; }
          tr:hover td { background: #1a1a1a; }
          
          .method-val { font-size: 1rem; font-weight: 700; color: var(--p); }
          .time-cell { font-weight: 600; color: var(--text); }
          
          .shield-card { border-radius: 12px; padding: 24px; margin-bottom: 40px; border: 1px solid var(--border); width: 100%; }
          .shield-card.safe { background: rgba(16, 185, 129, 0.05); border-color: rgba(16, 185, 129, 0.2); }
          .shield-card.danger { background: rgba(248, 113, 113, 0.05); border-color: rgba(248, 113, 113, 0.2); }
          .shield-title { display: flex; align-items: center; gap: 10px; margin-bottom: 12px; }
          .status-dot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; }
          .dot-success { background: var(--success); box-shadow: 0 0 10px var(--success); }
          .dot-danger { background: var(--danger); box-shadow: 0 0 10px var(--danger); }
          
          .user-grid { display: flex !important; flex-wrap: wrap !important; gap: 10px !important; justify-content: flex-start !important; }
          .user-badge { 
             background: #1a1523; 
             border: 1px solid #4c1d95; 
             color: #e9d5ff; 
             padding: 8px 18px; 
             border-radius: 20px; 
             font-size: 0.85rem; 
             font-weight: 600; 
             display: inline-flex !important; 
             align-items: center; 
             gap: 8px; 
             white-space: nowrap;
          }
          .user-badge.tracked { border-color: #10b981; color: #ecfdf5; background: rgba(5, 150, 105, 0.05); }
          
          .platform-indicator { font-size: 0.6rem; padding: 2px 5px; border-radius: 4px; color: white; font-weight: 800; text-transform: uppercase; }
          .p-twitch { background: #a855f7; box-shadow: 0 0 5px rgba(168, 85, 247, 0.4); }
          .p-tiktok { background: #ff0050; box-shadow: 0 0 5px rgba(255, 0, 80, 0.4); }
          .p-youtube { background: #FF0000; box-shadow: 0 0 5px rgba(255, 0, 0, 0.4); }
          .p-other { background: #525252; }
          
          .box { background: var(--card); border: 1px solid var(--border); padding: 24px; border-radius: 12px; margin-bottom: 20px; width: 100%; }
          .box-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px; }
          .box-title { font-weight: 700; font-size: 1.1rem; color: var(--text); }
          .box-desc { color: var(--sub); font-size: 0.85rem; }
          
          .config-row { display: flex; gap: 20px; margin-bottom: 15px; }
          .input-group { display: flex; flex-direction: column; gap: 6px; flex: 1; }
          .input-group label { font-size: 0.75rem; color: var(--sub); font-weight: 600; text-align: left; }
          
          input[type="text"], input[type="number"], input[type="password"] { 
            background: var(--input) !important; 
            border: 1px solid var(--border) !important; 
            color: white !important; 
            padding: 10px 14px !important; 
            border-radius: 6px !important; 
            font-size: 0.9rem !important; 
            outline: none !important; 
          }
          
          @keyframes pulse {
            0% { transform: scale(0.95); opacity: 0.5; }
            50% { transform: scale(1.05); opacity: 1; }
            100% { transform: scale(0.95); opacity: 0.5; }
          }
          
          pre { background: #000; padding: 15px; border-radius: 8px; font-size: 0.8rem; color: #4ade80; overflow-x: auto; max-height: 300px; display: none; margin-top: 20px; }

          /* ── Responsive utility classes (desktop values match replaced inline styles) ── */
          .admin-valve-grid { display: grid; grid-template-columns: 2fr 1.2fr; gap: 20px; }
          .admin-security-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-top: 20px; }
          .admin-ops-row { display: flex; justify-content: space-between; align-items: center; gap: 20px; }
          .admin-ops-input-row { display: flex; gap: 10px; align-items: center; }

          @media (max-width: 600px) {
            body { padding: 16px !important; }

            .admin-header {
              grid-template-columns: 1fr !important;
              text-align: center;
              gap: 16px;
              margin-bottom: 24px;
            }
            .header-left { align-items: center; }
            .header-right { justify-content: center; }

            .table-container { overflow-x: auto !important; }
            .table-container table { min-width: 700px; }

            .box-header {
              flex-direction: column;
              align-items: flex-start;
              gap: 12px;
            }
            .box-header .btn { width: 100%; }

            .config-row { flex-direction: column; gap: 12px; }

            .admin-valve-grid { grid-template-columns: 1fr; }
            .admin-security-grid { grid-template-columns: 1fr; }

            .admin-ops-row {
              flex-direction: column;
              align-items: flex-start;
            }
            .admin-ops-row .btn { width: 100%; }

            .admin-ops-input-row {
              flex-direction: column;
              align-items: stretch;
              width: 100%;
            }
            .admin-ops-input-row input[type="text"] { width: 100%; box-sizing: border-box; }
            .admin-ops-input-row .btn { width: 100%; }
          }
        </style>
      </head>
      <body>
        <div class="admin-viewport">
            <header class="admin-header">
              <div class="header-left">
                <h1>Tracker Admin</h1>
                <p class="subtitle">Logged as <b>${currentUser}</b>.</p>
              </div>

              <div class="header-center">
                <a href="/" title="Back to Home" style="display: flex; align-items: center;">
                  <img src="/logo.png" alt="Nikov Tracker Logo" class="admin-logo">
                </a>
              </div>

              <div class="header-right">
                <div style="display: flex; align-items: center; gap: 8px; background: rgba(16, 185, 129, 0.05); padding: 6px 12px; border-radius: 99px; border: 1px solid rgba(16, 185, 129, 0.15);">
                  <span class="status-dot dot-success" style="animation: pulse 2s infinite"></span>
                  <span style="font-size: 0.75rem; color: var(--success); font-weight: 800; letter-spacing: 0.05em;">SERVER LIVE</span>
                </div>
                <button onclick="handleLogout()" class="btn btn-ghost btn-md">Logout</button>
              </div>
            </header>
          
          <div class="admin-stats-grid">
            <div class="admin-metric-card">
              <div class="card-label">Avg Hits/Day (All Time)</div>
              <div class="card-value">${summary.daily_avg || 0}</div>
            </div>
            <div class="admin-metric-card">
              <div class="card-label">Total Hits (Last 48h)</div>
              <div class="card-value">${summary.total_48h_scrapes || 0}</div>
            </div>
            <div class="admin-metric-card">
              <div class="card-label">Avg Hits/Hour (Last 48h)</div>
              <div class="card-value">${summary.avg_48h_hourly || 0}</div>
            </div>
            <div class="admin-metric-card" style="border-color: ${(stats.uniquePlayersCount || 0) > 1 ? 'var(--p)' : 'var(--border)'}">
              <div class="card-label" style="${(stats.uniquePlayersCount || 0) > 1 ? 'color:var(--p)' : ''}">Live Overlay Users</div>
              <div class="card-value">
                ${stats.uniquePlayersCount || 0} 
              </div>
              <div style="font-size:0.7rem; color:var(--sub); margin-top:5px;">
                Total instances: <b>${stats.concurrentCount || 0}</b>
                ${renderConcurrentPlatforms(stats.concurrentBreakdown)}
              </div>
            </div>
          </div>

          ${renderSectionActivityLogs(stats, summary)}
          ${renderSectionOverlayManagement(stats, config, secret)}
          ${renderSectionAdminOperations(config, secret)}
          ${renderSectionSecurityUsers(users, stats, lockdownRemaining)}
          ${renderSectionDangerZone()}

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

            async function handleAddToSync() {
              const username = document.getElementById('syncPlayerName').value.trim();
              if (!username) {
                if (window.Toast) return Toast.error('Username is required.');
                return alert('Username is required.');
              }

              const res = await fetch('/api/admin/track-player', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + adminKey },
                body: JSON.stringify({ username })
              });

              if (res.ok) {
                if (window.trackTrackerEvent) window.trackTrackerEvent('admin_track_player', { player: username.toLowerCase(), is_admin: true });
                if (window.Toast) Toast.success('Player "' + username + '" added to Sync List!');
                document.getElementById('syncPlayerName').value = '';
                setTimeout(() => location.reload(), 1500);
              } else {
                if (window.Toast) Toast.error('Failed to add player. Unauthorized or Server error.');
              }
            }

            async function seedEpicIds() {
              if (window.Toast) Toast.success('Seeding Epic IDs... this may take a moment.', 3000);
              const res = await fetch('/api/admin/seed-epic-ids', {
                method: 'POST',
                headers: { 'Authorization': 'Bearer ' + adminKey }
              });
              const data = await res.json();
              if (res.ok) {
                const msg = 'Seeded: ' + (data.seeded?.length || 0) + ' | Skipped: ' + (data.skipped?.length || 0) + ' | Failed: ' + (data.failed?.length || 0);
                if (window.Toast) Toast.success(msg, 6000);
              } else {
                if (window.Toast) Toast.error('Seed failed: ' + (data.error || 'Unknown error'));
              }
            }

            async function pushLeaderboardRefresh(mode) {
              const lbMode = mode === 'reload' ? 'reload' : 'br';
              const lbLabel = lbMode === 'reload' ? 'Reload leaderboard' : 'Leaderboard';
              if (window.Toast) Toast.success('Triggering ' + lbLabel.toLowerCase() + ' refresh\u2026', 2000);
              try {
                const res = await fetch(window.location.origin + '/api/admin/refresh-leaderboard?key=' + adminKey + '&source=admin&mode=' + lbMode);
                const finalUrl = new URL(res.url);
                if (finalUrl.searchParams.has('refreshed')) {
                  if (window.Toast) Toast.success(lbLabel + ' updated!', 5000);
                } else {
                  const error = finalUrl.searchParams.get('error') || 'Unknown error';
                  if (window.Toast) Toast.error('Refresh failed: ' + error);
                }
              } catch (err) {
                if (window.Toast) Toast.error('Network error: ' + err.message);
              }
            }

            async function handleMigrate() {
              const oldName = document.getElementById('migrateOld').value.trim();
              const newName = document.getElementById('migrateNew').value.trim();
              if (!oldName || !newName) {
                if (window.Toast) return Toast.error('Both usernames are required.');
                return alert('Both usernames are required.');
              }

              Modal.show(
                'Confirm Identity Migration',
                'This will transfer all ELO history, record and automated sync status from "' + oldName + '" to "' + newName + '". DATA OF "' + oldName + '" WILL BE DELETED BY THE END.',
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
              const username = document.getElementById('deleteUsername').value.trim();
              if (!username) {
                if (window.Toast) return Toast.error('Username required for wipe.');
                return alert('Username required for wipe.');
              }

              Modal.show(
                'Wipe Player Data',
                'Are you sure you want to PERMANENTLY delete all records and sync status for "' + username + '"? This cannot be undone.',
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
              
              if (type === 'sync') {
                if (window.Toast) Toast.success('Retrieving sync list...', 2000);
                try {
                  const res = await fetch('/api/admin/tracked-players?key=' + encodeURIComponent(key));
                  const data = await res.json();
                  const players = data.players || [];
                  
                  if (players.length === 0) {
                    if (window.Toast) Toast.error('No tracked players found.', 4000);
                    return;
                  }
                  
                  if (window.Toast) Toast.success(\`Starting manual sync for \${players.length} players. Do not close this tab!\`, 4000);
                  
                  let successCount = 0;
                  for (let i = 0; i < players.length; i++) {
                    const p = players[i];
                    if (window.Toast) Toast.success(\`[\${i+1}/\${players.length}] Syncing \${p}...\`, 2000);
                    
                    const fetchRes = await fetch('/api/search/' + encodeURIComponent(p) + '?source=force-cron&trigger=admin_force_sync', {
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

            async function confirmRollSeason() {
              const suffix = document.getElementById('seasonSuffix').value.trim().toLowerCase();
              if (!suffix) return Toast.error('Season suffix is required (e.g. c7s2)', 3000);
              if (!/^[a-z0-9-]+$/.test(suffix)) return Toast.error('Suffix must be letters, numbers, or hyphens only.', 3000);

              Modal.show(
                'Start New Season',
                'This will archive all active player stats as &ldquo;' + suffix + '&rdquo; ' +
                'and initialize fresh empty profiles for all tracked players. ' +
                'The overlay will show zero data until the next sync. This cannot be undone.',
                async () => {
                  const key = new URLSearchParams(window.location.search).get('key') || '';
                  const res = await fetch('/api/admin/archive-season', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key },
                    body: JSON.stringify({ suffix })
                  });
                  const data = await res.json();
                  if (res.ok) {
                    if (window.trackTrackerEvent) window.trackTrackerEvent('admin_roll_season', { suffix, is_admin: true });
                    Toast.success(
                      'Season &ldquo;' + suffix + '&rdquo; started! ' +
                      data.archived + ' profiles archived, ' + data.initialized + ' initialized.',
                      6000
                    );
                    document.getElementById('seasonSuffix').value = '';
                    setTimeout(() => location.reload(), 2500);
                  } else {
                    Toast.error(data.error || 'Failed to roll season. Check server logs.', 5000);
                  }
                }
              );
            }

            async function confirmReset(type) {
              Modal.show('Clear Monthly Telemetry', 'This will clear all telemetry charts and monthly totals. Continue?', async () => {
                const key = new URLSearchParams(window.location.search).get('key') || '';
                const res = await fetch('/api/admin/reset-telemetry', {
                  method: 'POST',
                  headers: { 'Authorization': 'Bearer ' + key }
                });

                if (res.ok) {
                  if (window.trackTrackerEvent) window.trackTrackerEvent('admin_purge_action', { type: type, is_admin: true });
                  if (window.Toast) Toast.success('Analytics cleared!', 4000);
                  setTimeout(() => location.reload(), 2000);
                } else {
                  if (window.Toast) Toast.error('Failed to execute reset. Check master key.', 4000);
                }
              });
            }

            // Trigger success toast if updated
            const params = new URLSearchParams(window.location.search);
            
            async function handleLogout() {
              try {
                await fetch('/api/logout', { method: 'POST' });
              } catch {}

              // [V5.5] Strict Identity Isolation: always runs regardless of fetch result
              sessionStorage.removeItem('user_session');
              Object.keys(localStorage).forEach(key => {
                if (key.startsWith('cache_')) localStorage.removeItem(key);
              });

              window.location.href = '/login';
            }

            async function showCreateUserModal() {
              Modal.show(
                'Create New Access Account',
                \`<div style="display: flex; flex-direction: column; gap: 4px; text-align: left; padding: 10px 0;">
                  <div class="input-block">
                    <label class="input-label">Username</label>
                    <input type="text" id="newUsername" class="modal-input" placeholder="e.g. colleague_name">
                  </div>
                  <div class="input-block">
                    <label class="input-label">Fortnite Player Name</label>
                    <input type="text" id="newPlayerName" class="modal-input" placeholder="e.g. nikov 晓">
                  </div>
                  <div class="input-block">
                    <label class="input-label">Password</label>
                    <input type="password" id="newPass" class="modal-input" placeholder="••••••••">
                  </div>
                  <div class="input-block" style="margin-bottom: 0;">
                    <label class="input-label">Role</label>
                    <select id="newRole" class="modal-input">
                      <option value="player">Player</option>
                      <option value="admin">Admin</option>
                    </select>
                  </div>
                </div>\`,
                async () => {
                  const username = document.getElementById('newUsername').value.trim();
                  const playerName = document.getElementById('newPlayerName').value.trim();
                  const password = document.getElementById('newPass').value.trim();
                  const role = document.getElementById('newRole').value;

                  if (!username || !password) {
                    if (window.Toast) Toast.error('Missing username or password');
                    return;
                  }

                  const res = await fetch('/api/admin/users', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ username, playerName, password, role })
                  });

                  if (res.ok) {
                    if (window.Toast) Toast.success('Access account created!');
                    setTimeout(() => location.reload(), 1000);
                  } else {
                    const data = await res.json();
                    if (window.Toast) Toast.error(data.error || 'Failed to create user');
                  }
                }
              );
            }

            async function handleDeleteUser(username) {
              Modal.show(
                'Revoke Access',
                'Are you sure you want to revoke access for <b>' + username + '</b>? This account will no longer be able to access restricted areas.',
                async () => {
                  const res = await fetch('/api/admin/users/' + username, {
                    method: 'DELETE'
                  });

                  if (res.ok) {
                    location.reload();
                  } else {
                    const data = await res.json();
                    if (window.Toast) Toast.error(data.error || 'Failed to delete user');
                  }
                }
              );
            }

            async function handleEditUserPlayer(username, currentName) {
              Modal.show(
                'Link Player Account',
                \`<div class="input-block" style="margin-top: 10px;">
                  <label class="input-label">Fortnite Player Name for \${username}</label>
                  <input type="text" id="editPlayerInput" class="modal-input" value="\${currentName || ''}" placeholder="e.g. Nikov 晓">
                </div>\`,
                async () => {
                  const newName = document.getElementById('editPlayerInput').value.trim();
                  const res = await fetch('/api/admin/users/' + username + '/player', {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ playerName: newName })
                  });

                  if (res.ok) {
                    if (window.Toast) Toast.success('Linked player updated!');
                    setTimeout(() => location.reload(), 500);
                  } else {
                    const data = await res.json();
                    if (window.Toast) Toast.error(data.error || 'Failed to update player');
                  }
                }
              );
            }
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
