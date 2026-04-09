const express = require('express');
const router = express.Router();
const path = require('path');
const { requireAuth, requireAdminKey } = require('../middlewares/auth');
const adminRoutes = require('./adminRoutes');

/**
 * Senior Architecture: View Rendering Router
 * Manages all HTML page delivery and view-level access control.
 */

// Root Page (Private Dashboard)
router.get('/', requireAuth, (req, res) => {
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
