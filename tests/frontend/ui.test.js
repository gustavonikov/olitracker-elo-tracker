/**
 * @jest-environment jsdom
 */

describe('UI Utilities', () => {
  beforeEach(() => {
    jest.resetModules();
    
    // Global Mocks MUST come before require
    window.CONFIG = { COMPARE: { MAX_PLAYERS: 5, MIN_PLAYERS: 2 } };
    window.createEl = (tag, cls, attrs = {}, text = '') => {
      const el = document.createElement(tag);
      if (cls) el.className = cls;
      Object.keys(attrs).forEach(k => el.setAttribute(k, attrs[k]));
      if (text) el.textContent = text;
      el.append = (...nodes) => nodes.forEach(n => el.appendChild(n));
      return el;
    };
    window.showToast = jest.fn();
    global.fetch = jest.fn();

    document.body.innerHTML = `
      <input data-id="main-search-input" id="search-input" />
      <button id="clear-input-btn"></button>
      <div id="refresh-badge" class=""><span class="refresh-time"></span></div>
      <div id="profile-dropdown"></div>
      <div id="security-modal"></div>
      <button id="save-password-btn"></button>
      <input id="old-pass" /><input id="new-pass" /><input id="confirm-pass" />
    `;

    require('../../public/js/ui');
  });

  test('updateClearBtn toggles button visibility based on input value', () => {
    const input = document.querySelector('[data-id="main-search-input"]');
    const btn = document.getElementById('clear-input-btn');

    input.value = 'test';
    window.updateClearBtn();
    expect(btn.style.display).toBe('flex');

    input.value = '';
    window.updateClearBtn();
    expect(btn.style.display).toBe('none');
  });

  test('hardenSearchInputs randomizes ID and Name', () => {
    const input = document.querySelector('[data-id="main-search-input"]');
    const oldId = input.id;
    
    window.hardenSearchInputs();

    expect(input.id).not.toBe(oldId);
    expect(input.id).toMatch(/^v_/);
  });
});
