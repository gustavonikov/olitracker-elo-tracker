const { isAdmin, isOwner } = require('../../utils/authUtils');

describe('authUtils - Server-Side Auth Helpers', () => {

  describe('isAdmin', () => {
    test('returns false for null user', () => {
      expect(isAdmin(null)).toBe(false);
    });

    test('returns false for undefined user', () => {
      expect(isAdmin(undefined)).toBe(false);
    });

    test('returns false for non-admin role', () => {
      expect(isAdmin({ role: 'user' })).toBe(false);
      expect(isAdmin({ role: 'moderator' })).toBe(false);
    });

    test('returns true for admin role', () => {
      expect(isAdmin({ role: 'admin' })).toBe(true);
    });
  });

  describe('isOwner', () => {
    test('returns false for null user', () => {
      expect(isOwner(null, 'Alice')).toBe(false);
    });

    test('returns false when user has no playerName', () => {
      expect(isOwner({ role: 'user' }, 'Alice')).toBe(false);
    });

    test('returns false when playerName argument is empty', () => {
      expect(isOwner({ playerName: 'Alice' }, '')).toBe(false);
      expect(isOwner({ playerName: 'Alice' }, null)).toBe(false);
      expect(isOwner({ playerName: 'Alice' }, undefined)).toBe(false);
    });

    test('returns true when playerName matches (case-insensitive)', () => {
      const user = { playerName: 'Alice' };
      expect(isOwner(user, 'alice')).toBe(true);
      expect(isOwner(user, 'ALICE')).toBe(true);
      expect(isOwner(user, 'Alice')).toBe(true);
    });

    test('returns false when playerName does not match', () => {
      const user = { playerName: 'Alice' };
      expect(isOwner(user, 'Bob')).toBe(false);
    });

    test('does not bypass for admin — caller combines isAdmin(user) || isOwner(user, name)', () => {
      const admin = { playerName: 'Alice', role: 'admin' };
      expect(isOwner(admin, 'Bob')).toBe(false);
      expect(isAdmin(admin) || isOwner(admin, 'Bob')).toBe(true);
    });
  });
});
