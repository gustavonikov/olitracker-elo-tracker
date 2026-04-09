const logger = require('../utils/logger');

/**
 * Senior Architecture: Modular CORS Configuration
 * Handles production whitelists and multi-platform streaming compatibility (TikTok/OBS).
 */

const allowedOrigins = [
  'https://nikovelotracker.vercel.app',
  'https://nikov-tracker.vercel.app',
  'https://olitracker-elo-tracker-43q8c1u14.vercel.app'
];

const corsOptions = {
  origin: (origin, callback) => {
    // 1. Same-Origin or Non-Browser tools (Postman/cURL)
    if (!origin) return callback(null, true);
    
    // 2. Multi-Platform Compatibility: TikTok Studio/OBS often send 'null'
    if (origin === 'null') return callback(null, true);

    // 3. Environment Layer: Allow localhost during development
    if (origin.startsWith('http://localhost') || origin.startsWith('http://127.0.0.1')) {
      return callback(null, true);
    }

    // 4. Production Whitelist Audit
    if (allowedOrigins.includes(origin)) {
      return callback(null, true);
    }

    // 5. Block unauthorized origins
    logger.warn(`[CORS] Rejected origin attempt: ${origin}`);
    callback(new Error('Access Denied by CORS Policy'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With']
};

module.exports = corsOptions;
