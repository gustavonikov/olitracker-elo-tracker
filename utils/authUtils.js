/**
 * Auth utility helpers for server-side ownership and role checks.
 * Centralizes access control decisions to prevent rule divergence across controllers.
 *
 * Design note: isOwner() does NOT include an admin bypass. Callers that need
 * admin bypass should combine explicitly: `isAdmin(user) || isOwner(user, playerName)`.
 * This keeps the semantics of each function clear and composable.
 */

/**
 * Returns true if the given user has the admin role.
 *
 * @param {Object|null} user - The req.user object populated by the JWT middleware.
 * @returns {boolean}
 */
function isAdmin(user) {
  return user?.role === 'admin';
}

/**
 * Returns true if the given user is the owner of the requested playerName
 * (case-insensitive). Does NOT include an admin bypass.
 *
 * @param {Object|null} user - The req.user object populated by the JWT middleware.
 * @param {string} playerName - The player name being accessed.
 * @returns {boolean}
 */
function isOwner(user, playerName) {
  if (!user?.playerName || !playerName) return false;
  return user.playerName.toLowerCase() === playerName.toLowerCase();
}

module.exports = { isAdmin, isOwner };
