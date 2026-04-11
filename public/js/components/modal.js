/**
 * Nikov Tracker - Modal Component Manager
 * Premium custom modals with glassmorphism to replace default window.confirm()
 */
class ModalManager {
  constructor() {
    this.overlay = null;
    this.titleEl = null;
    this.descEl = null;
    this.confirmBtn = null;
    this.cancelBtn = null;
    this.callback = null;
    this.initialized = false;
  }

  _ensureDOM() {
    if (this.initialized) return;

    this.overlay = document.createElement('div');
    this.overlay.className = 'modal-overlay';
    this.overlay.id = 'modalOverlay';

    this.overlay.innerHTML = `
      <div class="modal-content">
        <div class="modal-title" id="modalTitle">Confirm Action</div>
        <div class="modal-desc" id="modalDesc">Are you sure you want to proceed? This action cannot be undone.</div>
        <div class="modal-actions">
          <button class="modal-btn-ghost" id="modalCancelBtn">Cancel</button>
          <button class="btn" id="modalConfirmBtn">Proceed</button>
        </div>
      </div>
    `;

    document.body.appendChild(this.overlay);

    this.titleEl = document.getElementById('modalTitle');
    this.descEl = document.getElementById('modalDesc');
    this.confirmBtn = document.getElementById('modalConfirmBtn');
    this.cancelBtn = document.getElementById('modalCancelBtn');

    this.cancelBtn.onclick = () => this.close();
    this.confirmBtn.onclick = () => {
      if (this.callback) this.callback();
      this.close();
    };

    this.initialized = true;
  }

  show(title, desc, callback) {
    this._ensureDOM();
    this.titleEl.textContent = title;
    this.descEl.innerHTML = desc; // Use innerHTML to allow basic formatting if needed
    this.callback = callback;

    // Tiny delay to ensure CSS transition triggers if just appended
    setTimeout(() => this.overlay.classList.add('active'), 10);
  }

  close() {
    if (!this.overlay) return;
    this.overlay.classList.remove('active');
    this.callback = null;
  }
}

// Global Singleton
const Modal = new ModalManager();

// Export if in module environment
if (typeof module !== 'undefined' && module.exports) {
  module.exports = Modal;
} else {
  window.Modal = Modal;
}
