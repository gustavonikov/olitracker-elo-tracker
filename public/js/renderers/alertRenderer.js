/**
 * AlertRenderer - Responsible for generating premium UI alerts for system states.
 * Specifically handles the "Service Blocked" state with a non-alarmist, senior UX.
 *
 * [V5.6] Service Awareness Layer — Standardizing professional error communication.
 */
class AlertRenderer {
  /**
   * Builds a premium alert card for service interruptions (e.g., Cloudflare blocks).
   * 
   * @param {string} username - The player name that was being searched.
   * @param {string} message - The main warning message (e.g. from the API).
   * @param {string} [submessage] - Optional secondary context/action advice.
   * @returns {string} HTML string for the alert card.
   */
  static renderServiceBlock(username, message, submessage) {
    const safeUser = typeof escapeHtml === 'function' ? escapeHtml(username) : username;
    const safeMsg = typeof escapeHtml === 'function' ? escapeHtml(message) : message;
    
    return `
      <div class="result-card alert-card-blocked" style="
        background: linear-gradient(135deg, rgba(245, 158, 11, 0.08) 0%, rgba(239, 68, 68, 0.05) 100%);
        border: 1px solid rgba(245, 158, 11, 0.2);
        position: relative;
        overflow: hidden;
        animation: cardPulse 4s infinite ease-in-out;
      ">
        <!-- Background Decoration -->
        <div style="position: absolute; top: -20px; right: -20px; opacity: 0.03; transform: rotate(15deg);">
          <svg width="120" height="120" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
            <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path>
          </svg>
        </div>

        <div class="result-player" style="border-bottom: 1px solid rgba(245, 158, 11, 0.1); padding-bottom: 12px; margin-bottom: 16px;">
          <div class="result-player-header">
             <div style="background: rgba(245, 158, 11, 0.15); color: #f59e0b; padding: 6px; border-radius: 8px; margin-right: 12px; display: flex; align-items: center;">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path>
                  <line x1="12" y1="9" x2="12" y2="13"></line>
                  <line x1="12" y1="17" x2="12.01" y2="17"></line>
                </svg>
             </div>
             <div class="result-player-name" style="opacity: 0.9;">${safeUser}</div>
             <div class="result-rank" style="background: rgba(239, 68, 68, 0.1); color: #ef4444; border-color: rgba(239, 68, 68, 0.2);">Connectivity Issue</div>
          </div>
        </div>

        <div style="padding: 10px 0; display: flex; flex-direction: column; gap: 8px; align-items: center; text-align: center;">
          <div style="font-size: 1.1rem; font-weight: 700; color: #fef3c7;">${safeMsg}</div>
          <div style="font-size: 0.95rem; color: #d1d5db; line-height: 1.5; max-width: 90%;">
            The source website (Oli Tracker) is currently restricting automated connections to ensure server security.
          </div>
          <div style="margin-top: 12px; font-size: 0.85rem; color: #9ca3af; font-style: italic;">
            ${submessage || 'Access usually restores automatically once the external limit is lifted. Please try again later.'}
          </div>
        </div>

        <style>
          @keyframes cardPulse {
            0% { border-color: rgba(245, 158, 11, 0.2); box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1); }
            50% { border-color: rgba(245, 158, 11, 0.4); box-shadow: 0 0 15px rgba(245, 158, 11, 0.05); }
            100% { border-color: rgba(245, 158, 11, 0.2); box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1); }
          }
        </style>
      </div>
    `;
  }
}

// Global bridge
if (typeof window !== 'undefined') {
  window.AlertRenderer = AlertRenderer;
}
