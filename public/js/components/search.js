/**
 * SearchComponent - Handles search input logic and the suggestion dropdown.
 * Extracted from legacy index.html and ui.js.
 */
class SearchComponent {
  /**
   * Updates the search dropdown suggestions.
   * Restored 100% of the original logic, including categories and removal buttons.
   */
  static renderDropdown(targetInput, topUnrealPlayers = []) {
    const dropdown = document.getElementById('search-dropdown');
    if (!dropdown || !targetInput) return;

    const filter = targetInput.value;
    const val = filter.toLowerCase();
    const currentUser = window.StorageService?.getCurrentUser?.();
    const mePlayerName = currentUser?.playerName ?? null;
    const meMatch = mePlayerName && mePlayerName.toLowerCase().includes(val);

    const getBadgeUI = (name) => {
      const playerObj = topUnrealPlayers.find(p => p.name === name);
      const idx = playerObj ? playerObj.rank - 1 : -1;
      if (idx === -1) return { html: '' };
      const badgeStyles = {
        0: { color: 'var(--star)', bg: 'rgba(251, 191, 36, 0.1)', border: 'rgba(251, 191, 36, 0.3)', text: 'RANK 1' },
        1: { color: 'var(--sky-400)', bg: 'rgba(56, 189, 248, 0.1)', border: 'rgba(56, 189, 248, 0.3)', text: 'RANK 2' },
        2: { color: 'var(--orange-400)', bg: 'rgba(249, 115, 22, 0.1)', border: 'rgba(249, 115, 22, 0.3)', text: 'RANK 3' }
      };

      if (badgeStyles[idx]) {
        const s = badgeStyles[idx];
        return { html: `<div style="font-size: 0.6rem; color: ${s.color}; background: ${s.bg}; border: 1px solid ${s.border}; padding: 1px 4px; border-radius: 4px; margin-left: 8px; font-weight: 800; opacity: 1; letter-spacing: 0.05em;">${s.text}</div>` };
      }
      if (idx < 5) return { html: '<div style="font-size: 0.6rem; color: #fb7185; background: rgba(251, 113, 133, 0.1); border: 1px solid rgba(251, 113, 133, 0.3); padding: 1px 4px; border-radius: 4px; margin-left: 8px; font-weight: 700;">TOP 5</div>' };
      if (idx < 10) return { html: '<div style="font-size: 0.6rem; color: #e2e8f0; background: rgba(226, 232, 240, 0.1); border: 1px solid rgba(226, 232, 240, 0.3); padding: 1px 4px; border-radius: 4px; margin-left: 8px; font-weight: 700;">TOP 10</div>' };
      if (idx < 25) return { html: '<div style="font-size: 0.6rem; color: var(--muted); background: rgba(100, 116, 139, 0.1); border: 1px solid rgba(100, 116, 139, 0.2); padding: 1px 4px; border-radius: 4px; margin-left: 8px; font-weight: 600;">TOP 25</div>' };
      return { html: '' };
    };

    const favs = getFavorites().filter(f => f && f.toLowerCase().includes(val) && !window.StorageService.isOwner(f));
    const history = getHistory().filter(h => h && h.toLowerCase().includes(val) && !favs.includes(h) && !window.StorageService.isOwner(h));
    const top100 = topUnrealPlayers.filter(p =>
      p.name && p.name.toLowerCase().includes(val) && !favs.includes(p.name) && !history.includes(p.name) && !window.StorageService.isOwner(p.name)
    ).slice(0, 10).map(p => p.name);

    if (!meMatch && favs.length === 0 && history.length === 0 && top100.length === 0) {
      dropdown.style.display = 'none';
      return;
    }

    if (dropdown.parentNode !== targetInput.parentNode) {
      targetInput.parentNode.appendChild(dropdown);
    }

    let html = '';

    if (meMatch) {
      const meBadge = getBadgeUI(mePlayerName);
      const grindBadge = '<div style="font-size: 0.6rem; color: #a78bfa; background: rgba(167, 139, 250, 0.12); border: 1px solid rgba(167, 139, 250, 0.3); padding: 1px 4px; border-radius: 4px; margin-left: 8px; font-weight: 800; opacity: 1; letter-spacing: 0.05em;">GRINDER</div>';
      const meBadgeHtml = grindBadge + meBadge.html;

      html += '<div class="dropdown-section-title"><span><span class="dropdown-section-icon">🎮</span> ME</span></div>';
      html += `<div class="dropdown-item" onmousedown="window.applySuggestion('${escapeHtml(mePlayerName)}')">
        <span class="dropdown-icon">🎮</span>
        <span style="flex: 1">${escapeHtml(mePlayerName)}</span>
        ${meBadgeHtml}
      </div>`;
    }

    if (favs.length > 0) {
      html += '<div class="dropdown-section-title"><span><span class="dropdown-section-icon dropdown-icon-star">★</span> FAVORITES</span></div>';
      favs.forEach(f => {
        const badge = getBadgeUI(f);
        html += `<div class="dropdown-item" onmousedown="window.applySuggestion('${escapeHtml(f)}')">
          <span class="dropdown-icon dropdown-icon-star">★</span>
          <span style="flex: 1">${escapeHtml(f)}</span>
          ${badge.html}
          <button class="dropdown-item-remove" onmousedown="event.stopPropagation(); event.preventDefault(); window.removeFromFavorites('${escapeHtml(f)}')" title="Remove from favorites">&times;</button>
        </div>`;
      });
    }

    if (history.length > 0) {
      html += `<div class="dropdown-section-title">
        <span><span class="dropdown-section-icon">🕒</span> RECENT SEARCHES</span>
        <button class="dropdown-clear-btn" onmousedown="event.stopPropagation(); event.preventDefault(); window.clearAllHistory()">Clear All</button>
      </div>`;
      history.forEach(h => {
        const badge = getBadgeUI(h);
        html += `<div class="dropdown-item" onmousedown="window.applySuggestion('${escapeHtml(h)}')">
          <span class="dropdown-icon">🕒</span>
          <span style="flex: 1">${escapeHtml(h)}</span>
          ${badge.html}
          <button class="dropdown-item-remove" onmousedown="event.stopPropagation(); event.preventDefault(); window.deleteFromHistory('${escapeHtml(h)}')" title="Remove from history">&times;</button>
        </div>`;
      });
    }

    if (top100.length > 0) {
      html += '<div class="dropdown-section-title"><span><span class="dropdown-section-icon">🏆</span> TOP UNREAL PLAYERS</span></div>';
      top100.forEach(p => {
        const badge = getBadgeUI(p);
        html += `<div class="dropdown-item" onmousedown="window.applySuggestion('${escapeHtml(p)}')">
          <span class="dropdown-icon">🏆</span>
          <span style="flex: 1">${escapeHtml(p)}</span>
          ${badge.html}
        </div>`;
      });
    }

    dropdown.innerHTML = html;
    dropdown.style.display = 'block';
  }
}

// RESTORATION BRIDGE
window.renderSearchDropdown = (inp, tops) => SearchComponent.renderDropdown(inp, tops);
window.SearchComponent = SearchComponent;
