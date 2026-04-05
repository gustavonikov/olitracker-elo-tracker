require('dotenv').config();
const express = require('express');
const path = require('path');

const leaderboardService = require('./services/leaderboardService');
const adminRoutes = require('./routes/adminRoutes');
const playerRoutes = require('./routes/playerRoutes');
const auditLogger = require('./utils/auditLogger');

const app = express();
const PORT = process.env.PORT || 3000;

// --- GLOBAL MIDDLEWARE ---
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
app.use(auditLogger.logDetectiveMetadata);
app.use(express.static(path.join(__dirname, 'public')));

// --- ROUTES ---
app.use('/api/admin', adminRoutes);
app.use('/api', playerRoutes);

// Visual dashboard: /admin → adminRoutes handles GET /
// (Express strips the prefix, so router.get('/') matches /admin)
app.get('/admin', (req, res, next) => {
  req.url = '/';
  adminRoutes(req, res, next);
});

// --- BOOT ---
leaderboardService.initialize().catch(err => {
  console.error('[LeaderboardService] Boot failed:', err.message);
});

// Start server (local environment only)
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`\n🎮 Nikov Tracker server running at http://localhost:${PORT}\n`);
  });
}

module.exports = app;
