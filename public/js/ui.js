const { MAX_PLAYERS, MIN_PLAYERS } = CONFIG.COMPARE;

// UI Utilities are globally scoped via window.createEl, etc.

/**
 * Sets the result area to loading state.
 */

/**
 * Updates the visibility of the clear button and search tip.
 */
function updateClearBtn() {
  const input = document.querySelector('[data-id="main-search-input"]');
  const clearBtn = document.getElementById('clear-input-btn');

  if (!input || !clearBtn) return;

  clearBtn.style.display = input.value ? 'flex' : 'none';
}

/**
 * Clears the main username input.
 */
function clearInput() {
  const input = document.querySelector('[data-id="main-search-input"]');
  const updatedAtBadge = document.getElementById('refresh-badge');
  if (!input) return;

  input.value = '';
  updateClearBtn();
  if (updatedAtBadge) updatedAtBadge.classList.remove('visible');
  input.focus();
}

/**
 * Shows the last refresh time in the badge.
 * @param {string} currentTab - The active tab ID.
 */
function showRefreshedAt(currentTab) {
  const updatedAtBadge = document.getElementById('refresh-badge');
  if (!updatedAtBadge || (currentTab !== 'lookup' && currentTab !== 'today')) return;

  // Ensure the badge is displayed if we're in lookup mode
  updatedAtBadge.style.display = 'inline-flex';

  const now = new Date();
  const hhmm = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const timeEl = updatedAtBadge.querySelector('.refresh-time');
  if (timeEl) timeEl.textContent = `synced at ${hhmm}`;
  updatedAtBadge.classList.add('visible');
}

/**
 * Renders the lookup results in the UI.
 */

/**
 * Creates a compare input DOM element.
 */
function renderCompareInput(id, value = '') {
  const container = createEl('div', 'compare-input-group', { id: `compare-player-${id}` });

  const input = createEl('input', 'compare-input', {
    id: `v_${Math.random().toString(36).substring(7)}`,
    name: `v_${Math.random().toString(36).substring(7)}`,
    type: 'text',
    autocomplete: 'one-time-code',
    spellcheck: 'false',
    value: value,
    placeholder: 'Player...',
    style: 'position: relative; z-index: 1;'
  });
  input.oninput = () => {
    window.updateDropdown(input);
    updateCompareInputsState();
  };

  const clearBtn = createEl('button', 'clear-btn-compare', {
    id: `clear-compare-${id}`,
    title: 'Clear input',
    style: 'z-index: 10; font-weight: 700;'
  }, '×');
  clearBtn.onmousedown = (e) => e.preventDefault();
  clearBtn.onclick = () => window.clearCompareInput(id);

  const removeBtn = createEl('button', 'remove-player-btn', {
    id: `remove-compare-${id}`,
    title: 'Remove player',
    style: 'position: absolute; right: 6px; top: 50%; transform: translateY(-50%); background: rgba(239, 68, 68, 0.1); color: #ef4444; border: 1px solid rgba(239, 68, 68, 0.2); border-radius: 8px; width: 32px; height: 32px; display: none; align-items: center; justify-content: center; cursor: pointer; font-size: 1.1rem; transition: all 0.2s; z-index: 11; font-weight: 700;'
  }, '×');
  removeBtn.onmouseover = () => removeBtn.style.background = 'rgba(239, 68, 68, 0.2)';
  removeBtn.onmouseout = () => removeBtn.style.background = 'rgba(239, 68, 68, 0.1)';
  removeBtn.onclick = () => window.removeComparePlayer(id);

  container.append(input, clearBtn, removeBtn);
  return container;
}

/**
 * Updates comparison inputs state.
 */
function updateCompareInputsState() {
  const groups = document.querySelectorAll('.compare-input-group');
  const count = groups.length;

  groups.forEach((group, index) => {
    const input = group.querySelector('.compare-input');
    if (input) input.placeholder = `Player ${index + 1}...`;

    const removeBtn = group.querySelector('.remove-player-btn');
    const clearBtn = group.querySelector('.clear-btn-compare');

    if (count <= MIN_PLAYERS) {
      if (removeBtn) removeBtn.style.display = 'none';
      if (input) input.style.paddingRight = '48px';
      if (clearBtn) {
        const hasText = input.value.trim().length > 0;
        clearBtn.style.opacity = hasText ? '1' : '0';
        clearBtn.style.pointerEvents = hasText ? 'auto' : 'none';
      }
    } else {
      if (removeBtn) removeBtn.style.display = 'flex';
      if (input) input.style.paddingRight = '48px';
      if (clearBtn) {
        clearBtn.style.opacity = '0';
        clearBtn.style.pointerEvents = 'none';
      }
    }
  });

  const addBtn = document.getElementById('add-player-btn');
  if (addBtn) {
    if (count >= MAX_PLAYERS) {
      addBtn.style.display = 'none';
    } else {
      addBtn.style.display = 'block';
    }
  }
}

/**
 * Renders comparison results.
 */

// Global Exposure
window.MAX_COMPARE_PLAYERS = MAX_PLAYERS;
window.MIN_COMPARE_PLAYERS = MIN_PLAYERS;
window.setLoading = (mode) => UIController.setLoading(mode);
window.setError = (msg) => UIController.setError(msg);
window.updateClearBtn = updateClearBtn;
window.clearInput = clearInput;
window.showRefreshedAt = showRefreshedAt;
window.setResult = (data, tab) => UIController.setResult(data, tab);
window.renderSearchDropdown = (inp, tops) => SearchComponent.renderDropdown(inp, tops);
window.renderCompareInput = renderCompareInput;
window.updateCompareInputsState = updateCompareInputsState;
window.setCompareResult = (data, errs) => UIController.setCompareResult(data, errs);

/* --- Profile & Security Logic --- */

/**
 * Toggles the profile dropdown menu visibility.
 */
function toggleProfileMenu(e) {
  if (e) e.stopPropagation();
  const dropdown = document.getElementById('profile-dropdown');
  if (!dropdown) return;
  dropdown.classList.toggle('active');
}

/**
 * Closes dropdown when clicking outside.
 */
window.addEventListener('click', (e) => {
  const dropdown = document.getElementById('profile-dropdown');
  const trigger = document.querySelector('.profile-trigger');
  if (dropdown && dropdown.classList.contains('active')) {
    if (!dropdown.contains(e.target) && (!trigger || !trigger.contains(e.target))) {
      dropdown.classList.remove('active');
    }
  }
});

/**
 * Security Modal Management
 */
function openPasswordModal() {
  const modal = document.getElementById('security-modal');
  const dropdown = document.getElementById('profile-dropdown');
  if (dropdown) dropdown.classList.remove('active');
  if (modal) modal.classList.add('active');

  // Clear inputs
  document.getElementById('old-pass').value = '';
  document.getElementById('new-pass').value = '';
  document.getElementById('confirm-pass').value = '';
}

function closePasswordModal() {
  const modal = document.getElementById('security-modal');
  if (modal) modal.classList.remove('active');
}

/**
 * Handles the password change API request.
 */
async function handlePasswordChange() {
  const oldPassword = document.getElementById('old-pass').value;
  const newPassword = document.getElementById('new-pass').value;
  const confirmPassword = document.getElementById('confirm-pass').value;
  const btn = document.getElementById('save-password-btn');

  if (!oldPassword || !newPassword) {
    if (window.showToast) window.showToast('Please fill all fields.', 'error');
    return;
  }

  if (newPassword !== confirmPassword) {
    if (window.showToast) window.showToast('New passwords do not match.', 'error');
    return;
  }

  if (newPassword.length < 6) {
    if (window.showToast) window.showToast('Password must be at least 6 characters.', 'error');
    return;
  }

  btn.disabled = true;
  btn.textContent = 'Updating...';

  try {
    const response = await fetch('/api/auth/change-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ oldPassword, newPassword })
    });

    const data = await response.json();

    if (response.ok) {
      if (window.showToast) window.showToast('Password updated successfully!', 'success');
      closePasswordModal();
    } else {
      if (window.showToast) window.showToast(data.error || 'Update failed', 'error');
    }
  } catch {
    if (window.showToast) window.showToast('Network error, try again.', 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Update Password';
  }
}

/**
 * Randomizes the id/name of the main search input to defeat browser autofill mappings.
 */
function hardenSearchInputs() {
  const mainInput = document.querySelector('[data-id="main-search-input"]');
  if (mainInput) {
    // Break the mapping by using meaningless keys
    const randId = `v_${Math.random().toString(36).substring(7)}`;
    const randName = `v_${Math.random().toString(36).substring(7)}`;

    mainInput.id = randId;
    mainInput.setAttribute('name', randName);
    console.log('[Security] Search input identifiers randomized.');
  }
}

// Initialize hardening
document.addEventListener('DOMContentLoaded', hardenSearchInputs);

// Expose new functions globally
window.hardenSearchInputs = hardenSearchInputs;
window.toggleProfileMenu = toggleProfileMenu;
window.openPasswordModal = openPasswordModal;
window.closePasswordModal = closePasswordModal;
window.handlePasswordChange = handlePasswordChange;
window.handleLogout = async () => {
  try {
    await fetch('/api/logout', { method: 'POST' });
  } catch {}

  // [V5.5] Strict Identity Isolation: Wipe session AND persistent player cache
  if (typeof sessionStorage !== 'undefined') {
    sessionStorage.removeItem('user_session');
  }

  // Wipe local player cache but retain search history/favorites
  if (typeof localStorage !== 'undefined') {
    Object.keys(localStorage).forEach(key => {
      // FIX: Local cache uses 'cache_', not 'player:'
      if (key.startsWith('cache_')) localStorage.removeItem(key);
    });
  }

  // Clean Slate: Always redirect to pure login, no parameters.
  window.location.href = '/login';
};
