const pino = require('pino');

/**
 * Professional Logger Utility
 * Configured for high performance and structured output (Vercel-native JSON).
 * Follows DRY and SOLID principles as a singleton instance.
 */

const isProduction = process.env.NODE_ENV === 'production' || !!process.env.VERCEL;

// Use 'pino-pretty' for better local developer experience
const transport = isProduction
  ? undefined
  : {
      target: 'pino-pretty',
      options: {
        colorize: true,
        translateTime: 'SYS:HH:MM:ss',
        ignore: 'pid,hostname',
      },
    };

const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  // Standardize the format to be Vercel-friendly for easier searching
  formatters: {
    level: (label) => {
      return { level: label.toUpperCase() };
    },
  },
  timestamp: pino.stdTimeFunctions.isoTime,
}, transport);

module.exports = logger;
