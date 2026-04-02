const MASTER_KEY = process.env.ADMIN_SECRET;

/**
 * Returns true if the provided key matches the master key,
 * or if no master key is configured (open dev mode).
 * @param {string|undefined} key
 * @returns {boolean}
 */
function isValidAdminKey(key) {
  if (!MASTER_KEY) return true;
  return key === MASTER_KEY;
}

/**
 * Middleware: Protects admin routes.
 * Accepts the key via query string (?key=) or Authorization header (Bearer).
 * Localhost requests are always allowed.
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 */
function requireAdminKey(req, res, next) {
  const isLocal = req.hostname === 'localhost' || req.hostname === '127.0.0.1';
  if (isLocal) return next();

  const key = req.query.key
    || (req.headers['authorization'] || '').replace('Bearer ', '').trim()
    || req.body?.key;

  if (!isValidAdminKey(key)) {
    const isHtmlRequest = (req.headers['accept'] || '').includes('text/html');
    if (isHtmlRequest) {
      return res.status(401).send('<h1>Access Denied</h1><p>Master Key Required.</p>');
    }
    return res.status(401).json({ error: 'Unauthorized' });
  }

  next();
}

module.exports = { requireAdminKey, isValidAdminKey };
