/**
 * @jest-environment jsdom
 */

describe('NavigationService', () => {
  beforeEach(() => {
    jest.resetModules();
    require('../../public/js/navigationService');
  });

  test('getPathname and getSearch return location properties', () => {
    expect(window.NavigationService.getPathname()).toBe(window.location.pathname);
    expect(window.NavigationService.getSearch()).toBe(window.location.search);
  });
});
