require('dotenv').config();
const express = require('express');
const path = require('path');
const cookieParser = require('cookie-parser');
const cors = require('cors');
const logger = require('./utils/logger');

const UserService = require('./services/userService');
const apiRoutes = require('./routes/apiRoutes');
const viewRoutes = require('./routes/viewRoutes');
const trafficShield = require('./middlewares/trafficShield');

const app = express();
const PORT = process.env.PORT || 3000;

const corsOptions = require('./config/cors');

app.use(trafficShield);
app.use(cors(corsOptions));

// --- GLOBAL MIDDLEWARE ---
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
// --- ROUTES ---

// 1. API Layer
app.use('/api', apiRoutes);

// 2. View Layer (HTML — protected routes)
app.use('/', viewRoutes);

// 3. Static Assets (Failsafe fallback for CSS/JS/Images)
app.use(express.static(path.join(__dirname, 'public')));

// --- BOOT ---
async function boot() {
  await UserService.seedAdmin().catch(err => {
    logger.error(`[UserService] Admin seeding failed: ${err.message}`);
  });
}

boot();

// Global Error Handler — serializes AppError (and unexpected throws) as clean JSON.
// Must be registered AFTER routes and BEFORE the 404 handler (4-arg signature is required by Express).
app.use((err, req, res, next) => {
  const status  = err.status || 500;
  const message = err.message || 'Internal Server Error';

  if (status >= 500) {
    logger.error(`[GlobalError] ${status} — ${message}\n${err.stack || ''}`);
  } else {
    logger.warn(`[GlobalError] ${status} — ${message}`);
  }

  if (res.headersSent) return next(err);
  res.status(status).json({ error: message });
});

// Global 404 Handler - The Void Experience
app.use((req, res) => {
  res.status(404).sendFile(path.join(__dirname, 'public', '404.html'));
});

// Start server (local environment only)
if (require.main === module) {
  app.listen(PORT, () => {
    logger.info(`\n🎮 Nikov Tracker server running at http://localhost:${PORT}\n`);
  });
}

module.exports = app;
