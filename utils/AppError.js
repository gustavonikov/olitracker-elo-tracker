/**
 * AppError — Standardized application error class.
 *
 * Replaces the pattern of:
 *   const err = new Error('message');
 *   err.status = 503;
 *   err.isLockdown = true;
 *   throw err;
 *
 * With:
 *   throw new AppError(503, 'message', { isLockdown: true, retryAfter: ms });
 *
 * All extra properties (isLockdown, retryAfter, etc.) are spread onto the instance,
 * so all existing catch-site checks (err.isLockdown, err.status, err.retryAfter)
 * continue to work without changes.
 */
class AppError extends Error {
  /**
   * @param {number} status - HTTP status code.
   * @param {string} message - Error message.
   * @param {Object} [extras={}] - Additional properties (e.g. { isLockdown, retryAfter }).
   */
  constructor(status, message, extras = {}) {
    super(message);
    this.name   = 'AppError';
    this.status = status;
    Object.assign(this, extras);
  }
}

module.exports = AppError;
