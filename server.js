require('dotenv').config();
const express = require('express');
const path = require('path');
const cookieParser = require('cookie-parser');
const cors = require('cors');
const logger = require('./utils/logger');

const leaderboardService = require('./services/leaderboardService');
const UserService = require('./services/userService');
const leaderboardService = require('./services/leaderboardService');
const UserService = require('./services/userService');

const app = express();
const PORT = process.env.PORT || 3000;

const corsOptions = require('./config/cors');

app.use(cors(corsOptions));

// --- GLOBAL MIDDLEWARE ---
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
const apiRoutes = require('./routes/apiRoutes');
const viewRoutes = require('./routes/viewRoutes');

// --- ROUTES ---

// 1. API Layer
app.use('/api', apiRoutes);

// 2. View Layer (HTML)
app.use('/', viewRoutes);

// 3. Static Assets (Failsafe)
app.use(express.static(path.join(__dirname, 'public')));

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
