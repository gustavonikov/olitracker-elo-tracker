const express = require('express');
const router = express.Router();
const path = require('path');
const { requireAuth, requireAdminKey } = require('../middlewares/auth');
const adminRoutes = require('./adminRoutes');

/**
 * Senior Architecture: View Rendering Router
 * Manages all HTML page delivery and view-level access control.
 */

// Root Page (Private Dashboard) - Smart Redirect for Logged-In Users
router.get('/', requireAuth, (req, res) => {
  // UX REFINERY: If user is logged in but no 'name' is in URL, auto-redirect to their playerName
  if (!req.query.name && req.user?.playerName) {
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
