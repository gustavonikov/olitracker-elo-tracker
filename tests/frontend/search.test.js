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
      isOwner: jest.fn(() => false),
      getCurrentUser: jest.fn(() => null)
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

    test('[null guard] does not crash when topUnrealPlayers contains entries with null or missing name', () => {
      const input = document.querySelector('[data-id="main-search-input"]');
      input.value = '';

      const topPlayersWithNulls = [
        { name: null, rank: 1 },
        { name: 'ValidPlayer', rank: 2 },
        { rank: 3 }
      ];

      expect(() => {
        window.renderSearchDropdown(input, topPlayersWithNulls);
      }).not.toThrow();

      const dropdown = document.getElementById('search-dropdown');
      expect(dropdown.innerHTML).toContain('ValidPlayer');
      expect(dropdown.innerHTML).not.toContain('null');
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

  describe('"ME" section (authenticated user)', () => {
    test('TC-01: renders ME section at the top when user is logged in', () => {
      window.StorageService.getCurrentUser.mockReturnValue({ playerName: 'Nikov', role: 'user' });
      const input = document.querySelector('[data-id="main-search-input"]');
      input.value = '';

      window.renderSearchDropdown(input, []);

      const dropdown = document.getElementById('search-dropdown');
      // Should contain the section title
      expect(dropdown.innerHTML).toContain('ME');
      // Should contain the player name
      expect(dropdown.innerHTML).toContain('Nikov');
      // Should contain the GRINDER badge (default identity for authenticated user)
      expect(dropdown.innerHTML).toContain('GRINDER');
      // Check it is at the very top (before any other potential content)
      expect(dropdown.innerHTML.indexOf('ME')).toBeLessThan(dropdown.innerHTML.indexOf('FAVORITES') === -1 ? 9999 : dropdown.innerHTML.indexOf('FAVORITES'));
    });

    test('TC-03: excludes logged-in user from FAVORITES to avoid duplication', () => {
      window.StorageService.getCurrentUser.mockReturnValue({ playerName: 'Nikov', role: 'user' });
      // isOwner must mirror StorageService.isOwner: true only for the logged-in player's name
      window.StorageService.isOwner.mockImplementation(
        (name) => name.toLowerCase() === 'nikov'
      );
      window.getFavorites.mockReturnValue(['Nikov', 'OtherPlayer']);

      const input = document.querySelector('[data-id="main-search-input"]');
      input.value = '';

      window.renderSearchDropdown(input, []);

      const dropdown = document.getElementById('search-dropdown');
      const html = dropdown.innerHTML;

      // MY PROFILE section must exist and contain Nikov
      const myProfileSectionEnd = html.indexOf('FAVORITES');
      expect(myProfileSectionEnd).toBeGreaterThan(-1);
      const myProfileHtml = html.slice(0, myProfileSectionEnd);
      expect(myProfileHtml).toContain('Nikov');

      // The FAVORITES section must NOT contain Nikov (no duplication)
      const favoritesHtml = html.slice(myProfileSectionEnd);
      expect(favoritesHtml).not.toContain("applySuggestion('Nikov')");

      // Verify OtherPlayer is still rendered in Favorites
      expect(dropdown.innerHTML).toContain('OtherPlayer');
    });

    test('TC-05: does not render ME section when user is not logged in', () => {
      window.StorageService.getCurrentUser.mockReturnValue(null);
      const input = document.querySelector('[data-id="main-search-input"]');
      input.value = '';

      window.renderSearchDropdown(input, []);

      const dropdown = document.getElementById('search-dropdown');
      expect(dropdown.innerHTML).not.toContain('ME');
      expect(dropdown.innerHTML).not.toContain('YOU');
      expect(dropdown.innerHTML).not.toContain('GRINDER');
    });

    test('TC-06: does not render ME section if filter does not match username', () => {
      window.StorageService.getCurrentUser.mockReturnValue({ playerName: 'Nikov', role: 'user' });
      const input = document.querySelector('[data-id="main-search-input"]');
      input.value = 'Xyz'; // Does not match Nikov

      window.renderSearchDropdown(input, []);

      const dropdown = document.getElementById('search-dropdown');
      expect(dropdown.innerHTML).not.toContain('ME');
    });

    test('TC-07: renders GRINDER + rank badge when user is in top 100', () => {
      window.StorageService.getCurrentUser.mockReturnValue({ playerName: 'Nikov', role: 'user' });
      window.StorageService.isOwner.mockReturnValue(false);
      const input = document.querySelector('[data-id="main-search-input"]');
      input.value = '';

      window.renderSearchDropdown(input, [{ name: 'Nikov', rank: 1 }]);

      const dropdown = document.getElementById('search-dropdown');
      // Both badges must coexist in the ME item
      expect(dropdown.innerHTML).toContain('GRINDER');
      expect(dropdown.innerHTML).toContain('RANK 1');
      // GRINDER must appear before RANK 1 (identity before status)
      expect(dropdown.innerHTML.indexOf('GRINDER')).toBeLessThan(dropdown.innerHTML.indexOf('RANK 1'));
    });
  });
});
