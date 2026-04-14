/**
 * userService.test.js - Comprehensive hardening for authentication and identity logic.
 */

const bcrypt = require('bcryptjs');
const kvStore = require('../../utils/kvStore');
const logger = require('../../utils/logger');
let UserService;
let bcryptInstance;
let kvStoreInstance;
let loggerInstance;

// Mock dependencies
jest.mock('bcryptjs');
jest.mock('../../utils/kvStore');
jest.mock('../../utils/logger', () => ({
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
  debug: jest.fn()
}));
jest.mock('../../services/dataResolver/apiResolver', () => ({
  fetchAndPersistEpicId: jest.fn().mockResolvedValue({})
}));

describe('UserService - Authentication & Identity Suite', () => {
  const USERS_KEY = 'auth:users';
  const mockUser = {
    username: 'testuser',
    passwordHash: 'hashed_pwd',
    playerName: 'PlayerOne',
    role: 'player'
  };

  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    
    // Re-acquire fresh mock instances
    bcryptInstance = require('bcryptjs');
    kvStoreInstance = require('../../utils/kvStore');
    loggerInstance = require('../../utils/logger');
    UserService = require('../../services/userService');
    
    // Default mock behaviors
    kvStoreInstance.hgetall.mockResolvedValue({});
    kvStoreInstance.hget.mockResolvedValue(null);
    kvStoreInstance.hset.mockResolvedValue('OK');
    kvStoreInstance.run.mockResolvedValue(1);
    
    bcryptInstance.hash.mockResolvedValue('hashed_pwd');
    bcryptInstance.compare.mockResolvedValue(true);
  });

  describe('Authentication Logic', () => {
    test('authenticate() returns safe user on valid credentials', async () => {
      kvStoreInstance.hgetall.mockResolvedValue({
        'testuser': JSON.stringify(mockUser)
      });
      
      const result = await UserService.authenticate(' TESTUSER ', 'password123');
      
      expect(result.username).toBe('testuser');
      expect(result.passwordHash).toBeUndefined();
      expect(bcryptInstance.compare).toHaveBeenCalledWith('password123', 'hashed_pwd');
    });

    test('authenticate() returns null on invalid password', async () => {
      kvStoreInstance.hgetall.mockResolvedValue({
        'testuser': JSON.stringify(mockUser)
      });
      bcryptInstance.compare.mockResolvedValue(false);
      
      const result = await UserService.authenticate('testuser', 'wrong');
      expect(result).toBeNull();
      expect(loggerInstance.warn).toHaveBeenCalled();
    });

    test('authenticate() returns null on missing user', async () => {
      kvStoreInstance.hgetall.mockResolvedValue({});
      const result = await UserService.authenticate('none', 'pwd');
      expect(result).toBeNull();
    });

    test('authenticate() handles system errors gracefully', async () => {
      kvStoreInstance.hgetall.mockRejectedValue(new Error('Redis Down'));
      const result = await UserService.authenticate('test', 'pwd');
      expect(result).toBeNull();
      expect(loggerInstance.error).toHaveBeenCalled();
    });
  });

  describe('User Management (CRUD)', () => {
    test('getUser() returns sanitized user data', async () => {
      kvStoreInstance.hget.mockResolvedValue(JSON.stringify(mockUser));
      const result = await UserService.getUser('testuser');
      expect(result.username).toBe('testuser');
      expect(result.passwordHash).toBeUndefined();
    });

    test('upsertUser() creates a new account and handles auto-tracking', async () => {
      // 1. Uniqueness check mock (listUsers called internally)
      kvStoreInstance.hgetall.mockResolvedValue({});
      
      const res = await UserService.upsertUser('NewUser', 'pwd', 'NewPlayer', 'player');
      
      expect(res.success).toBe(true);
      expect(bcryptInstance.hash).toHaveBeenCalled();
      // Verify HDEL and ZADD for tracking
      expect(kvStoreInstance.hset).toHaveBeenCalledWith(USERS_KEY, 'newuser', expect.any(String));
      expect(kvStoreInstance.run).toHaveBeenCalledWith(expect.arrayContaining(['ZADD', 'stats:v2:tracked_players']));
      
      // Verify displayUsername preservation
      const savedData = JSON.parse(kvStoreInstance.hset.mock.calls[0][2]);
      expect(savedData.displayUsername).toBe('NewUser');
    });

    test('upsertUser() blocks duplicate player name linking', async () => {
      kvStoreInstance.hgetall.mockResolvedValue({
        'existing': JSON.stringify({ playerName: 'Taken' })
      });
      
      const res = await UserService.upsertUser('User2', 'pwd', 'Taken');
      expect(res.success).toBe(false);
      expect(res.error).toContain('already linked');
    });

    test('deleteUser() cleans up ZSET and HASH', async () => {
      kvStoreInstance.hget.mockResolvedValue(JSON.stringify(mockUser));
      
      const res = await UserService.deleteUser('testuser');
      
      expect(res).toBe(true);
      expect(kvStoreInstance.run).toHaveBeenCalledWith(expect.arrayContaining(['ZREM', 'stats:v2:tracked_players', 'playerone']));
      expect(kvStoreInstance.run).toHaveBeenCalledWith(expect.arrayContaining(['HDEL', USERS_KEY, 'testuser']));
    });

    test('updateUserPlayerName() handles name change and ZSET sync', async () => {
      kvStoreInstance.hgetall.mockResolvedValue({
        'testuser': JSON.stringify({ playerName: 'OldName' })
      });
      
      const res = await UserService.updateUserPlayerName('testuser', ' NewName ');
      
      expect(res.success).toBe(true);
      // Verify ZREM old and ZADD new
      expect(kvStoreInstance.run).toHaveBeenCalledWith(expect.arrayContaining(['ZREM', 'stats:v2:tracked_players', 'oldname']));
      expect(kvStoreInstance.run).toHaveBeenCalledWith(expect.arrayContaining(['ZADD', 'stats:v2:tracked_players', expect.any(String), 'newname']));
    });

    test('updateUserPlayerName() blocks duplicate name and returns error', async () => {
      kvStoreInstance.hgetall.mockResolvedValue({
        'user1': JSON.stringify({ playerName: 'Taken' }),
        'user2': JSON.stringify({ playerName: 'Other' })
      });
      
      const res = await UserService.updateUserPlayerName('user2', 'Taken');
      expect(res.success).toBe(false);
      expect(res.error).toContain('already linked');
    });
  });

  describe('Identity & EpicID Logic', () => {
    test('persistEpicId() merges data without overwriting', async () => {
      kvStoreInstance.hgetall.mockResolvedValue({
        'testuser': JSON.stringify({ playerName: 'P1', other: 'data' })
      });
      
      await UserService.persistEpicId('testuser', 'epic-uuid-123');
      
      const saved = JSON.parse(kvStoreInstance.hset.mock.calls[0][2]);
      expect(saved.epicId).toBe('epic-uuid-123');
      expect(saved.other).toBe('data');
    });

    test('persistEpicId() respects skipEpicId flag', async () => {
      kvStoreInstance.hgetall.mockResolvedValue({
        'bot': JSON.stringify({ skipEpicId: true })
      });
      
      await UserService.persistEpicId('bot', 'some-id');
      expect(kvStoreInstance.hset).not.toHaveBeenCalled();
    });

    test('getEpicIdByPlayerName() searches across all users', async () => {
      kvStoreInstance.hgetall.mockResolvedValue({
        'u1': JSON.stringify({ playerName: 'Alex', epicId: 'id-alex' }),
        'u2': JSON.stringify({ playerName: 'Bob', epicId: 'id-bob' })
      });
      
      const id = await UserService.getEpicIdByPlayerName(' BOB ');
      expect(id).toBe('id-bob');
    });
  });

  describe('Admin & System', () => {
    test('seedAdmin() creates initial account if missing and secret exists', async () => {
      process.env.ADMIN_SECRET = 'secret123';
      kvStoreInstance.hgetall.mockResolvedValue({}); // No users
      
      await UserService.seedAdmin();
      
      expect(kvStoreInstance.hset).toHaveBeenCalledWith(USERS_KEY, 'nikov', expect.stringContaining('admin'));
      delete process.env.ADMIN_SECRET;
    });

    test('seedAdmin() skips if ADMIN_SECRET is missing', async () => {
      delete process.env.ADMIN_SECRET;
      await UserService.seedAdmin();
      expect(kvStoreInstance.hset).not.toHaveBeenCalled();
    });

    test('changePassword() verifies old password before hashing new', async () => {
      kvStoreInstance.hgetall.mockResolvedValue({
        'user': JSON.stringify({ passwordHash: 'old_hash' })
      });
      
      const res = await UserService.changePassword('user', 'current', 'newbie');
      
      expect(res.success).toBe(true);
      expect(bcryptInstance.compare).toHaveBeenCalledWith('current', 'old_hash');
      expect(bcryptInstance.hash).toHaveBeenCalledWith('newbie', 12);
    });

    test('changePassword() returns false on incorrect current password', async () => {
      kvStoreInstance.hgetall.mockResolvedValue({
        'user': JSON.stringify({ passwordHash: 'old_hash' })
      });
      bcryptInstance.compare.mockResolvedValue(false);
      
      const res = await UserService.changePassword('user', 'wrong', 'new');
      expect(res.success).toBe(false);
      expect(res.error).toBe('Incorrect current password');
    });

    test('updateLastActivity() surgically updates timestamp', async () => {
      kvStoreInstance.hget.mockResolvedValue(JSON.stringify({ some: 'data' }));
      
      await UserService.updateLastActivity('user');
      
      const saved = JSON.parse(kvStoreInstance.hset.mock.calls[0][2]);
      expect(saved.lastActivity).toBeDefined();
      expect(saved.some).toBe('data');
    });
  });

  describe('Utility & Error Resilience', () => {
    test('listUsers() returns sanitized list even on empty DB', async () => {
      kvStoreInstance.hgetall.mockResolvedValue({});
      const list = await UserService.listUsers();
      expect(list).toEqual([]);
    });

    test('listUsers() injects displayUsername fallback', async () => {
      kvStoreInstance.hgetall.mockResolvedValue({
        'legacy': JSON.stringify({ playerName: 'X' })
      });
      const list = await UserService.listUsers();
      expect(list[0].displayUsername).toBe('legacy');
    });

    test('Internal error handling returns consistent failure objects', async () => {
      // Mock hset to fail to trigger the catch block in upsertUser
      kvStoreInstance.hset.mockRejectedValue(new Error('Fatal'));
      const res = await UserService.upsertUser('a','b','c');
      expect(res.success).toBe(false);
      expect(res.error).toBe('Internal server error');
    });
  });
});
