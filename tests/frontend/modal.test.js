/**
 * @jest-environment jsdom
 */

describe('ModalManager', () => {
  beforeEach(() => {
    jest.resetModules();
    document.body.innerHTML = '';
    jest.useFakeTimers();
    // In JSDOM with module.exports, we need to manually bridge or require
    window.Modal = require('../../public/js/components/modal');
  });

  test('show injects modal into DOM and triggers active class', () => {
    const cb = jest.fn();
    window.Modal.show('Title', 'Description', cb);

    const overlay = document.getElementById('modalOverlay');
    expect(overlay).not.toBeNull();
    expect(document.getElementById('modalTitle').textContent).toBe('Title');
    
    // Check for delay
    jest.advanceTimersByTime(20);
    expect(overlay.classList.contains('active')).toBe(true);
  });

  test('confirm button triggers callback and closes', () => {
    const cb = jest.fn();
    window.Modal.show('T', 'D', cb);

    const confirmBtn = document.getElementById('modalConfirmBtn');
    confirmBtn.click();

    expect(cb).toHaveBeenCalled();
    const overlay = document.getElementById('modalOverlay');
    expect(overlay.classList.contains('active')).toBe(false);
  });

  test('cancel button closes without callback', () => {
    const cb = jest.fn();
    window.Modal.show('T', 'D', cb);

    const cancelBtn = document.getElementById('modalCancelBtn');
    cancelBtn.click();

    expect(cb).not.toHaveBeenCalled();
    const overlay = document.getElementById('modalOverlay');
    expect(overlay.classList.contains('active')).toBe(false);
  });
});
