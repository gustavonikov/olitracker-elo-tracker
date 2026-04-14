/**
 * @jest-environment jsdom
 */

const StorageService = require('../../public/js/services/storageService');

describe('StorageService - Auth Helpers', () => {

  beforeEach(() => {
    window.sessionStorage.clear();
  });

  describe('isAdmin', () => {
    test('returns false when no session exists', () => {
      expect(StorageService.isAdmin()).toBe(false);
    });

    test('returns false for non-admin role', () => {
      window.sessionStorage.setItem('user_session', JSON.stringify({ playerName: 'Alice', role: 'user' }));
      expect(StorageService.isAdmin()).toBe(false);
    });

    test('returns true for admin role', () => {
      window.sessionStorage.setItem('user_session', JSON.stringify({ playerName: 'Alice', role: 'admin' }));
      expect(StorageService.isAdmin()).toBe(true);
    });
  });

  describe('isOwner', () => {
    test('returns false when no session exists', () => {
      expect(StorageService.isOwner('Alice')).toBe(false);
    });

    test('returns false when session has no playerName', () => {
      window.sessionStorage.setItem('user_session', JSON.stringify({ role: 'user' }));
      expect(StorageService.isOwner('Alice')).toBe(false);
    });

    test('returns true when playerName matches (case-insensitive)', () => {
      window.sessionStorage.setItem('user_session', JSON.stringify({ playerName: 'Alice', role: 'user' }));
      expect(StorageService.isOwner('alice')).toBe(true);
      expect(StorageService.isOwner('ALICE')).toBe(true);
      expect(StorageService.isOwner('Alice')).toBe(true);
    });

    test('returns false when playerName does not match', () => {
      window.sessionStorage.setItem('user_session', JSON.stringify({ playerName: 'Alice', role: 'user' }));
      expect(StorageService.isOwner('Bob')).toBe(false);
    });

    test('returns false when username argument is empty', () => {
      window.sessionStorage.setItem('user_session', JSON.stringify({ playerName: 'Alice', role: 'user' }));
      expect(StorageService.isOwner('')).toBe(false);
      expect(StorageService.isOwner(null)).toBe(false);
      expect(StorageService.isOwner(undefined)).toBe(false);
    });

    test('does not bypass for admin — caller combines isAdmin() || isOwner()', () => {
      window.sessionStorage.setItem('user_session', JSON.stringify({ playerName: 'Alice', role: 'admin' }));
      expect(StorageService.isOwner('Bob')).toBe(false);
      expect(StorageService.isAdmin() || StorageService.isOwner('Bob')).toBe(true);
    });
  });
});
