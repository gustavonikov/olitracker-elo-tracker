require('dotenv').config();
const express = require('express');
const path = require('path');
const cookieParser = require('cookie-parser');
const logger = require('./utils/logger');

const leaderboardService = require('./services/leaderboardService');
const UserService = require('./services/userService');
const adminRoutes = require('./routes/adminRoutes');
const playerRoutes = require('./routes/playerRoutes');
const AuthController = require('./controllers/authController');
const { requireAdminKey, requireAuth, optionalAuth } = require('./middlewares/auth');

const app = express();
const PORT = process.env.PORT || 3000;

// --- GLOBAL MIDDLEWARE ---
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
// --- ROUTES ---
// Root HTML (Private)
app.get('/', requireAuth, (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Static assets (CSS, JS, JS components, etc.)
app.use(express.static(path.join(__dirname, 'public')));

// Auth Endpoints
app.post('/api/login', AuthController.login);
app.post('/api/logout', AuthController.logout);
app.post('/api/auth/change-password', requireAuth, AuthController.changePassword);
app.get('/api/auth/me', optionalAuth, AuthController.me);

app.use('/api/admin', requireAdminKey, adminRoutes);
app.use('/api', requireAuth, playerRoutes);

// Visual Pages
app.get('/login', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'login.html'));
});

// Visual dashboard: /admin → adminRoutes handles GET /
app.get('/admin', requireAdminKey, (req, res, next) => {
  req.url = '/';
  adminRoutes(req, res, next);
});

// --- BOOT ---
async function boot() {
  await leaderboardService.initialize().catch(err => {
    logger.error(`[LeaderboardService] Boot failed: ${err.message}`);
  });
  
  await UserService.seedAdmin().catch(err => {
    logger.error(`[UserService] Admin seeding failed: ${err.message}`);
  });
}

boot();

// Start server (local environment only)
if (require.main === module) {
  app.listen(PORT, () => {
    logger.info(`\n🎮 Nikov Tracker server running at http://localhost:${PORT}\n`);
  });
}

module.exports = app;
