const express = require('express');
const router = express.Router();
const AuthController = require('../controllers/authController');
const adminRoutes = require('./adminRoutes');
const playerRoutes = require('./playerRoutes');
const { requireAdminKey, requireAuth, optionalAuth } = require('../middlewares/auth');

/**
 * Senior Architecture: Consolidated API Routing
 * Centralizes all endpoints under /api to ensure consistent middleware application.
 */

// --- 🔐 Auth Protection Layer ---
router.post('/login', AuthController.login);
router.post('/logout', requireAuth, AuthController.logout);
router.post('/auth/change-password', requireAuth, AuthController.changePassword);
router.get('/auth/me', optionalAuth, AuthController.me);

// --- 🛠️ Service Mounting ---
// All routes under adminRoutes will handle the /api/admin prefix internally if needed,
// but mounted here for logical grouping.
router.use('/admin', requireAdminKey, adminRoutes);

// Player specific lookup/stats (Base identity detection)
router.use('/', optionalAuth, playerRoutes);

module.exports = router;
