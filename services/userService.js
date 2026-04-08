const bcrypt = require('bcryptjs');
const kvStore = require('../utils/kvStore');
const logger = require('../utils/logger');

const USERS_KEY = 'auth:users';

/**
 * Service for managing user authentication and persistence.
 */
class UserService {
  /**
   * Authenticates a user by username and password.
   * @param {string} usernameProvided 
   * @param {string} password 
   * @returns {Promise<Object|null>} User object (without password) or null.
   */
  static async authenticate(usernameProvided, password) {
    if (!usernameProvided || !password) return null;
    const username = usernameProvided.toLowerCase().trim();

    try {
      const users = await kvStore.hgetall(USERS_KEY);
      const userDataRaw = users[username];

      if (!userDataRaw) {
        logger.warn(`[UserService] Auth failed: user '${username}' not found.`);
        return null;
      }

      const user = JSON.parse(userDataRaw);
      const isValid = await bcrypt.compare(password, user.passwordHash);

      if (!isValid) {
        logger.warn(`[UserService] Auth failed: invalid password for user '${username}'.`);
        return null;
      }

      // Return user without password hash
      const safeUser = { ...user };
      delete safeUser.passwordHash;
      return { username, ...safeUser };
    } catch (err) {
      logger.error(`[UserService] Authentication error: ${err.message}`);
      return null;
    }
  }

  /**
   * Creates a new user or updates existing one.
   * @param {string} usernameIn 
   * @param {string} password 
   * @param {string} playerName
   * @param {string} [role='player']
   * @returns {Promise<boolean>}
   */
  static async upsertUser(usernameIn, password, playerName, role = 'player') {
    if (!usernameIn || !password) return false;
    const username = usernameIn.toLowerCase().trim();

    try {
      const passwordHash = await bcrypt.hash(password, 12); // Hardened: 12 rounds
      const userData = JSON.stringify({
        passwordHash,
        playerName: playerName || '',
        role,
        createdAt: new Date().toISOString(),
        createdBy: 'system'
      });

      await kvStore.hset(USERS_KEY, username, userData);
      logger.info(`[UserService] User '${username}' upserted successfully as '${role}'.`);
      return true;
    } catch (err) {
      logger.error(`[UserService] Failed to upsert user: ${err.message}`);
      return false;
    }
  }

  /**
   * Deletes a user.
   * @param {string} usernameProvided 
   * @returns {Promise<boolean>}
   */
  static async deleteUser(usernameProvided) {
    if (!usernameProvided) return false;
    const username = usernameProvided.toLowerCase().trim();

    try {
      await kvStore.run(['HDEL', USERS_KEY, username]);
      logger.info(`[UserService] User '${username}' deleted.`);
      return true;
    } catch (err) {
      logger.error(`[UserService] Failed to delete user: ${err.message}`);
      return false;
    }
  }

  /**
   * Updates only the playerName for a specific user.
   * @param {string} usernameProvided 
   * @param {string} newPlayerName 
   * @returns {Promise<boolean>}
   */
  static async updateUserPlayerName(usernameProvided, newPlayerName) {
    if (!usernameProvided) return false;
    const username = usernameProvided.toLowerCase().trim();

    try {
      const users = await kvStore.hgetall(USERS_KEY);
      const userDataRaw = users[username];
      if (!userDataRaw) return false;

      const user = JSON.parse(userDataRaw);
      user.playerName = newPlayerName.trim();
      
      await kvStore.hset(USERS_KEY, username, JSON.stringify(user));
      logger.info(`[UserService] PlayerName updated for '${username}' -> '${user.playerName}'.`);
      return true;
    } catch (err) {
      logger.error(`[UserService] Failed to update playerName: ${err.message}`);
      return false;
    }
  }

  /**
   * Lists all users (without password hashes).
   * @returns {Promise<Array>}
   */
  static async listUsers() {
    try {
      const users = await kvStore.hgetall(USERS_KEY);
      return Object.entries(users).map(([username, data]) => {
        const parsed = JSON.parse(data);
        const safeUser = { ...parsed };
        delete safeUser.passwordHash;
        return { username, ...safeUser };
      });
    } catch (err) {
      logger.error(`[UserService] Failed to list users: ${err.message}`);
      return [];
    }
  }

  /**
   * Seeds the initial admin if no users exist.
   * Special logic: Uses existing ADMIN_SECRET as temp password.
   */
  static async seedAdmin() {
    const adminSecret = process.env.ADMIN_SECRET;
    if (!adminSecret) {
      logger.warn('[UserService] No ADMIN_SECRET found in env. Admin seeding skipped.');
      return;
    }

    try {
      const users = await kvStore.hgetall(USERS_KEY);
      if (!users['nikov']) {
        logger.info('[UserService] Administrative account not found. Seeding initial admin...');
        // Correct seed: username 'nikov', playerName 'nikov 晓', role 'admin'
        await this.upsertUser('nikov', adminSecret, 'nikov 晓', 'admin');
      }
    } catch (err) {
      logger.error(`[UserService] Admin seeding failed: ${err.message}`);
    }
  }

  /**
   * Securely changes a user's password.
   * @param {string} usernameProvided 
   * @param {string} oldPassword 
   * @param {string} newPassword 
   * @returns {Promise<{success:boolean, error?:string}>}
   */
  static async changePassword(usernameProvided, oldPassword, newPassword) {
    if (!usernameProvided || !oldPassword || !newPassword) return { success: false, error: 'All fields required' };
    const username = usernameProvided.toLowerCase().trim();

    try {
      const users = await kvStore.hgetall(USERS_KEY);
      const userDataRaw = users[username];
      if (!userDataRaw) return { success: false, error: 'User not found' };

      const user = JSON.parse(userDataRaw);
      const isValid = await bcrypt.compare(oldPassword, user.passwordHash);

      if (!isValid) {
        logger.warn(`[UserService] Password change failed: incorrect old password for '${username}'.`);
        return { success: false, error: 'Incorrect current password' };
      }

      // Hash and save new password
      user.passwordHash = await bcrypt.hash(newPassword, 12);
      await kvStore.hset(USERS_KEY, username, JSON.stringify(user));
      
      logger.info(`[UserService] Password changed successfully for '${username}'.`);
      return { success: true };
    } catch (err) {
      logger.error(`[UserService] Password change error: ${err.message}`);
      return { success: false, error: 'Internal server error' };
    }
  }
}

module.exports = UserService;
