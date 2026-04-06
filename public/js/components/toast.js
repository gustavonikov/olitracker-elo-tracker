/**
 * Nikov Tracker - Toast Component Manager
 * Modular, clean, and interactive notification system.
 */

class ToastManager {
  constructor() {
    this.container = null;
    this.toasts = [];
    this.initialized = false;
  }

  /**
   * Initializes the toast container in the DOM if it doesn't exist.
   */
  _ensureContainer() {
    if (this.container) return;
    
    this.container = document.createElement('div');
    this.container.id = 'toast-container';
    document.body.appendChild(this.container);
    this.initialized = true;
  }

  /**
   * Internal method to create and show a toast.
   */
  _show(message, type = 'info', duration = 5000) {
    this._ensureContainer();

    const toast = document.createElement('div');
    toast.className = `toast-item toast-${type}`;
    
    // Icons mapping
    const icons = {
      success: '<svg fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"></path></svg>',
      error: '<svg fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z"></path></svg>',
      warning: '<svg fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"></path></svg>',
      info: '<svg fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path></svg>'
    };

    toast.innerHTML = `
      <div class="toast-icon">${icons[type] || icons.info}</div>
      <div class="toast-content">
        <div class="toast-message">${this._escapeHtml(message)}</div>
      </div>
      <div class="toast-close" title="Dismiss">
        <svg fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" style="width: 16px; height: 16px;">
          <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12"></path>
        </svg>
      </div>
      <div class="toast-progress">
        <div class="toast-progress-bar" style="animation: toastProgress ${duration}ms linear forwards"></div>
      </div>
    `;

    this.container.appendChild(toast);

    // Initial animation trigger
    setTimeout(() => toast.classList.add('visible'), 10);

    // Auto-hide controller
    let hideTimeout = setTimeout(() => this.hide(toast), duration);

    // Interaction behavior: pause on hover? 
    // Usually toasts are short and interactive enough that we don't need pause, 
    // but we support clicking the close button or the toast itself.
    
    toast.querySelector('.toast-close').onclick = (e) => {
      e.stopPropagation();
      clearTimeout(hideTimeout);
      this.hide(toast);
    };

    toast.onclick = () => {
      clearTimeout(hideTimeout);
      this.hide(toast);
    };

    return toast;
  }

  /**
   * Removes a toast from the container with animation.
   */
  hide(toast) {
    if (!toast || toast.classList.contains('hiding')) return;
    
    toast.classList.add('hiding');
    toast.classList.remove('visible');
    
    // Wait for the transition to finish before removing from DOM
    setTimeout(() => {
      if (toast.parentNode) {
        toast.parentNode.removeChild(toast);
      }
    }, 500);
  }

  /**
   * Helper to prevent XSS.
   */
  _escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  /**
   * Public API methods
   */
  success(msg, duration = 5000) { return this._show(msg, 'success', duration); }
  error(msg, duration = 5000) { return this._show(msg, 'error', duration); }
  warning(msg, duration = 5000) { return this._show(msg, 'warning', duration); }
  info(msg, duration = 5000) { return this._show(msg, 'info', duration); }
}

// Global Singleton for easy use
const Toast = new ToastManager();

// If in a module environment, export it
if (typeof module !== 'undefined' && module.exports) {
  module.exports = Toast;
} else {
  window.Toast = Toast;
  
  // --- Global Legacy Helper (UX Bridge) ---
  // Provides a simple named global access point for better debugging and stack traces
  window.showToast = function showToast(msg, type = 'info') {
    if (typeof Toast[type] === 'function') {
      Toast[type](msg);
    } else {
      Toast.info(msg);
    }
  };
}
