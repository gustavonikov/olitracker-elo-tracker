const bcrypt = require('bcryptjs');
const kvStore = require('../utils/kvStore');
const logger = require('../utils/logger');
// Note: apiResolver is required lazily inside upsertUser to break the circular dependency
// (userService → apiResolver → userService).

const USERS_KEY = 'auth:users';

/**
 * Service for managing user authentication and persistence.
 */
class UserService {
  /**
   * Authenticates a user by username and password.
   * 
   * @param {string} usernameProvided - The username to authenticate.
   * @param {string} password - The raw password provided.
   * @returns {Promise<Object|null>} User object (without password hash) or null if authentication fails.
   * @async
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
   * Fetches a single user's data by username (fresh Redis read).
   * Use this when you need up-to-date fields (e.g. epicId) that may not be in a cached JWT.
   *
   * @param {string} username - The account username.
   * @returns {Promise<Object|null>} User object (without passwordHash) or null if not found.
   * @async
   */
  static async getUser(username) {
    if (!username) return null;
    const key = username.toLowerCase().trim();
    try {
      const raw = await kvStore.hget(USERS_KEY, key);
      if (!raw) return null;
      const user = JSON.parse(raw);
      delete user.passwordHash;
      return { username: key, ...user };
    } catch (err) {
      logger.error(`[UserService] getUser failed for '${key}': ${err.message}`);
      return null;
    }
  }

  /**
   * Creates a new user or updates an existing one (Upsert).
   * 
   * @param {string} usernameIn - Desired username.
   * @param {string} password - Raw password (will be hashed).
   * @param {string} playerName - Fortnite player name to link.
   * @param {string} role - Access level ('admin' or 'player').
   * @returns {Promise<{success: boolean, error?: string}>}
   * @version 5.4 - Added displayUsername preservation
   * @async
   */
  static async upsertUser(usernameIn, password, playerName, role = 'player') {
    if (!usernameIn || !password) return { success: false, error: 'Username and password required' };
    const username = usernameIn.toLowerCase().trim();

    try {
      // 1. Uniqueness Guard: Ensure non-admin players have unique names
      if (playerName) {
        const isTaken = await this._isPlayerNameTaken(playerName, username);
        if (isTaken) {
          const msg = `Player nick '${playerName}' is already linked to another account.`;
          logger.warn(`[UserService] Upsert failed: ${msg}`);
          return { success: false, error: msg };
        }
      }

      const passwordHash = await bcrypt.hash(password, 12); // Hardened: 12 rounds
      const userData = JSON.stringify({
        passwordHash,
        playerName: playerName || '',
        displayUsername: (usernameIn || username).trim(), // [V5.4] Preserve original casing
        role,
        createdAt: new Date().toISOString(),
        createdBy: 'system'
      });

      await kvStore.hset(USERS_KEY, username, userData);
      logger.info(`[UserService] User '${username}' upserted successfully as '${role}'.`);

      // [AUTO-TRACK] If a playerName is linked, automatically add to the tracking list for seasonal sync
      if (playerName) {
        const syncListKey = 'stats:v2:tracked_players';
        await kvStore.run(['ZADD', syncListKey, Date.now().toString(), playerName.toLowerCase()]);
        logger.info(`[UserService] Player '${playerName}' automatically added to sync list (Reason: Account Linked).`);

        try {
          // Lazy require breaks the circular dependency: userService ↔ apiResolver
          const { fetchAndPersistEpicId } = require('./dataResolver/apiResolver');
          await fetchAndPersistEpicId(playerName, username);
        } catch (epicErr) {
          logger.warn(`[UserService] epicId resolution failed for '${playerName}': ${epicErr.message}. User created without epicId.`);
        }
      }

      return { success: true };
    } catch (err) {
      logger.error(`[UserService] Failed to upsert user: ${err.message}`);
      return { success: false, error: 'Internal server error' };
    }
  }

  /**
   * Deletes a user account from storage.
   * 
   * @param {string} usernameProvided - The username to delete.
   * @returns {Promise<boolean>} True if deletion was successful.
   * @async
   */
  static async deleteUser(usernameProvided) {
    if (!usernameProvided) return false;
    const username = usernameProvided.toLowerCase().trim();

    try {
      // Fetch user to get their playerName before deletion for ZREM cleanup
      const user = await this.getUser(username);
      if (user && user.playerName) {
        await kvStore.run(['ZREM', 'stats:v2:tracked_players', user.playerName.toLowerCase()]);
        logger.info(`[UserService] Player '${user.playerName}' removed from tracked_players (Reason: Account Deleted).`);
      }

      await kvStore.run(['HDEL', USERS_KEY, username]);
      logger.info(`[UserService] User '${username}' deleted.`);
      return true;
    } catch (err) {
      logger.error(`[UserService] Failed to delete user: ${err.message}`);
      return false;
    }
  }

  /**
   * Updates only the linked playerName for a specific user.
   * 
   * @param {string} usernameProvided - The username to update.
   * @param {string} newPlayerName - The new Fortnite name to link.
   * @returns {Promise<{success: boolean, error?: string}>} Object indicating success status.
   * @async
   */
  static async updateUserPlayerName(usernameProvided, newPlayerName) {
    if (!usernameProvided) return { success: false, error: 'Username required' };
    const username = usernameProvided.toLowerCase().trim();

    try {
      const users = await kvStore.hgetall(USERS_KEY);
      const userDataRaw = users[username];
      if (!userDataRaw) return { success: false, error: 'User not found' };

      const user = JSON.parse(userDataRaw);
      const oldPlayerName = user.playerName;
      const cleanedNewName = newPlayerName.trim();

      // 1. Uniqueness Guard
      if (cleanedNewName) {
        const isTaken = await this._isPlayerNameTaken(cleanedNewName, username);
        if (isTaken) {
          const msg = `Player nick '${cleanedNewName}' is already linked to another account.`;
          logger.warn(`[UserService] Update failed: ${msg}`);
          return { success: false, error: msg };
        }
      }

      user.playerName = cleanedNewName;

      await kvStore.hset(USERS_KEY, username, JSON.stringify(user));
      logger.info(`[UserService] PlayerName updated for '${username}' -> '${user.playerName}'.`);

      // [AUTO-TRACK SYNC] Manage ZSET membership based on nickname changes
      const syncListKey = 'stats:v2:tracked_players';
      if (oldPlayerName && oldPlayerName.toLowerCase() !== cleanedNewName.toLowerCase()) {
        await kvStore.run(['ZREM', syncListKey, oldPlayerName.toLowerCase()]);
      }
      
      if (cleanedNewName) {
        await kvStore.run(['ZADD', syncListKey, Date.now().toString(), cleanedNewName.toLowerCase()]);
        logger.info(`[UserService] Tracking updated for '${cleanedNewName}' (Account: ${username}).`);
      }

      return { success: true };
    } catch (err) {
      logger.error(`[UserService] Failed to update playerName: ${err.message}`);
      return { success: false, error: 'Internal server error' };
    }
  }

  /**
   * Lists all registered users.
   * 
   * @returns {Promise<Array<Object>>} List of user objects (sanitized, excluding hashes).
   * @version 5.4 - Injected displayUsername fallback logic
   * @async
   */
  static async listUsers() {
    try {
      const users = await kvStore.hgetall(USERS_KEY);
      return Object.entries(users).map(([username, data]) => {
        const parsed = JSON.parse(data);
        const safeUser = { ...parsed };
        delete safeUser.passwordHash;
        return { username, ...safeUser, displayUsername: safeUser.displayUsername || username };
      });
    } catch (err) {
      logger.error(`[UserService] Failed to list users: ${err.message}`);
      return [];
    }
  }

  /**
   * Seeds the initial administrative account if no users exist in the system.
   * Special logic: Uses existing ADMIN_SECRET (if available) as the initial password.
   * 
   * @returns {Promise<void>}
   * @async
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
        // Correct seed: username 'nikov', playerName 'nikov 暁', role 'admin'
        await this.upsertUser('nikov', adminSecret, 'nikov 暁', 'admin');
      }
    } catch (err) {
      logger.error(`[UserService] Admin seeding failed: ${err.message}`);
    }
  }

  /**
   * Securely changes a user's password.
   * 
   * @param {string} usernameProvided - The username.
   * @param {string} oldPassword - The current password for verification.
   * @param {string} newPassword - The new password to be set.
   * @returns {Promise<{success: boolean, error?: string}>} Result status.
   * @async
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

  /**
   * Persists the resolved epicId into the user's object in auth:users.
   * Non-destructive — merges epicId without overwriting other fields.
   *
   * @param {string} username - The auth username (key in auth:users HASH).
   * @param {string} epicId - The resolved Epic Games UUID.
   * @returns {Promise<void>}
   * @async
   */
  static async persistEpicId(username, epicId) {
    if (!username || !epicId) return;
    const key = username.toLowerCase().trim();
    try {
      const users = await kvStore.hgetall(USERS_KEY);
      const raw = users[key];
      if (!raw) {
        logger.warn(`[UserService] persistEpicId: user '${key}' not found in auth:users.`);
        return;
      }
      const user = JSON.parse(raw);

      // Respect skipEpicId flag — test/service accounts that must not receive an epicId.
      if (user.skipEpicId) {
        logger.info(`[UserService] persistEpicId: user '${key}' has skipEpicId=true, skipping.`);
        return;
      }

      user.epicId = epicId;
      await kvStore.hset(USERS_KEY, key, JSON.stringify(user));
      logger.info(`[UserService] epicId '${epicId}' persisted for user '${key}'.`);
    } catch (err) {
      logger.error(`[UserService] persistEpicId failed for '${key}': ${err.message}`);
    }
  }

  /**
   * Resolves the epicId for a registered user by their linked playerName.
   * Used by the scraper strategy and authController to avoid reading player:stats.
   *
   * @param {string} playerName - The Epic/game username linked to an auth account.
   * @returns {Promise<string|null>} The stored epicId, or null if not found.
   * @async
   */
  static async getEpicIdByPlayerName(playerName) {
    if (!playerName) return null;
    const target = playerName.toLowerCase().trim();
    try {
      const users = await kvStore.hgetall(USERS_KEY);
      for (const raw of Object.values(users)) {
        const user = JSON.parse(raw);
        if (user.playerName && user.playerName.toLowerCase().trim() === target) {
          return user.epicId || null;
        }
      }
      return null;
    } catch (err) {
      logger.error(`[UserService] getEpicIdByPlayerName failed for '${playerName}': ${err.message}`);
      return null;
    }
  }

  /**
   * Internal helper to verify if a playerName is already in use by another account.
   * 
   * @param {string} playerName - The name to check.
   * @param {string|null} [excludeUsername=null] - Exclude this user from the check (for updates).
   * @returns {Promise<boolean>} True if the name is already taken.
   * @async
   * @private
   */
  static async _isPlayerNameTaken(playerName, excludeUsername = null) {
    if (!playerName) return false;
    const target = playerName.toLowerCase().trim();

    try {
      const users = await this.listUsers();
      return users.some(u =>
        u.username !== excludeUsername &&
        u.playerName &&
        u.playerName.toLowerCase().trim() === target
      );
    } catch (err) {
      logger.error(`[UserService] Error checking playerName uniqueness: ${err.message}`);
      return true; // Safety default: assume taken if check fails
    }
  }

  /**
   * Updates the lastActivity timestamp for a user.
   * Surgical update: only modifies the lastActivity field.
   *
   * @param {string} username - The account username.
   * @returns {Promise<void>}
   * @async
   */
  static async updateLastActivity(username) {
    if (!username) return;
    const key = username.toLowerCase().trim();
    try {
      const raw = await kvStore.hget(USERS_KEY, key);
      if (!raw) return;
      const user = JSON.parse(raw);
      user.lastActivity = new Date().toISOString();
      await kvStore.hset(USERS_KEY, key, JSON.stringify(user));
      logger.info(`[UserService] Activity updated for user '${key}'.`);
    } catch (err) {
      logger.error(`[UserService] updateLastActivity failed for '${key}': ${err.message}`);
    }
  }
}

module.exports = UserService;
