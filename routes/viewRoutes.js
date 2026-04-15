const express = require('express');
const router = express.Router();
const path = require('path');
const { requireAdminKey, requireAuth } = require('../middlewares/auth');
const adminRoutes = require('./adminRoutes');
const { isAdmin } = require('../utils/authUtils');

/**
 * Senior Architecture: View Rendering Router
 * Manages all HTML page delivery and view-level access control.
 */

// Root Page (Private) - Fully protected. Unauthenticated users are server-redirected to /login.
router.get('/', requireAuth, (req, res) => {
  const hasNameParam = !!req.query.name;

  // UX REFINERY:
  // If user is Admin, they get a CLEAN LANDING on '/' (as requested).
  // If user is Player, they get the AUTO-STATS redirect '/?name=...'.
  if (!hasNameParam && !isAdmin(req.user) && req.user?.playerName) {
    return res.redirect(`/?name=${encodeURIComponent(req.user.playerName)}`);
  }

  res.sendFile(path.join(__dirname, '../public', 'index.html'));
});

// Login Page (Public)
router.get('/login', (req, res) => {
  res.sendFile(path.join(__dirname, '../public', 'login.html'));
});

// Admin Dashboard (Internal View Delegation)
router.get('/admin', requireAdminKey, (req, res, next) => {
  req.url = '/'; // Reset URL for sub-router
  adminRoutes(req, res, next);
});

module.exports = router;
