/**
 * @jest-environment jsdom
 */

require('../../public/js/utils');
require('../../public/js/config');
require('../../public/js/components/search');
require('../../public/js/ui');

describe('Search Expansion & Defense (search.js / ui.js)', () => {
  beforeEach(() => {
    // Mock StorageService before each test
    window.StorageService = {
      isAdmin: jest.fn(() => false),
      isOwner: jest.fn(() => false)
    };
    document.body.innerHTML = `
      <div id="search-container">
        <input data-id="main-search-input" id="original-id" name="original-name" />
        <div id="search-dropdown" style="display: none;"></div>
      </div>
    `;
    
    // Mock storage globals used by search.js
    window.getFavorites = jest.fn(() => []);
    window.getHistory = jest.fn(() => []);
    window.applySuggestion = jest.fn();
    window.removeFromFavorites = jest.fn();
    window.deleteFromHistory = jest.fn();
    window.clearAllHistory = jest.fn();
  });

  describe('hardenSearchInputs() — Chrome Autofill Defense', () => {
    test('randomizes id and name attributes to break heuristic mapping', () => {
      const input = document.querySelector('[data-id="main-search-input"]');
      const oldId = input.id;
      const oldName = input.getAttribute('name');

      window.hardenSearchInputs();

      expect(input.id).not.toBe(oldId);
      expect(input.id).toMatch(/^v_[a-z0-9]+/);
      expect(input.getAttribute('name')).not.toBe(oldName);
      expect(input.getAttribute('name')).toMatch(/^v_[a-z0-9]+/);
    });
  });

  describe('SearchComponent.renderDropdown()', () => {
    test('renders top players with correct high-fidelity badges', () => {
      const input = document.querySelector('[data-id="main-search-input"]');
      input.value = 'Nikov';
      
      const topPlayers = [
        { name: 'Nikov', rank: 1 },
        { name: 'Nikov2', rank: 2 },
        { name: 'Nikov3', rank: 3 },
        { name: 'Nikov4', rank: 4 }
      ];

      window.renderSearchDropdown(input, topPlayers);

      const dropdown = document.getElementById('search-dropdown');
      expect(dropdown.style.display).toBe('block');
      expect(dropdown.innerHTML).toContain('RANK 1');
      expect(dropdown.innerHTML).toContain('RANK 2');
      expect(dropdown.innerHTML).toContain('RANK 3');
      expect(dropdown.innerHTML).toContain('TOP 5');
    });

    test('hides dropdown when no matches exist in favs, history, or tops', () => {
      const input = document.querySelector('[data-id="main-search-input"]');
      input.value = 'UnknownPlayer';
      
      window.renderSearchDropdown(input, []);

      const dropdown = document.getElementById('search-dropdown');
      expect(dropdown.style.display).toBe('none');
    });

    test('renders categories (Favorites, Recent) in correct order', () => {
      window.getFavorites.mockReturnValue(['FavA']);
      window.getHistory.mockReturnValue(['HistB']);
      
      const input = document.querySelector('[data-id="main-search-input"]');
      input.value = '';
      
      window.renderSearchDropdown(input, []);

      const dropdown = document.getElementById('search-dropdown');
      expect(dropdown.innerHTML).toContain('FAVORITES');
      expect(dropdown.innerHTML).toContain('RECENT SEARCHES');
      
      // Check order via index
      const favIdx = dropdown.innerHTML.indexOf('FAVORITES');
      const histIdx = dropdown.innerHTML.indexOf('RECENT SEARCHES');
      expect(favIdx).toBeLessThan(histIdx);
    });
  });
});
