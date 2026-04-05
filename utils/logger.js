const pino = require('pino');

// Enhanced detection for Vercel environment vs Local
const isProduction = process.env.NODE_ENV === 'production';
const isVercel = !!process.env.VERCEL;

let logger;

if (isVercel) {
  // VERCEL PRODUCTION: Restore "Nikov Style" (Pure Strings)
  // This removes all JSON noise (pid, level, time) and shows only the message,
  // making it much easier to read at a glance in the Vercel dashboard.
  logger = {
    info: (msg) => console.log(typeof msg === 'object' ? JSON.stringify(msg) : msg),
    warn: (msg) => console.warn(typeof msg === 'object' ? JSON.stringify(msg) : msg),
    error: (msg) => console.error(typeof msg === 'object' ? JSON.stringify(msg) : msg),
    debug: (msg) => console.debug(typeof msg === 'object' ? JSON.stringify(msg) : msg)
  };
} else {
  // LOCAL/DEVELOPMENT: Keep Professional Pino with Colors
  const transport = {
    target: 'pino-pretty',
    options: {
      colorize: true,
      translateTime: 'SYS:HH:MM:ss',
      ignore: 'pid,hostname',
    },
  };

  logger = pino({
    level: process.env.LOG_LEVEL || 'info',
  }, transport);
}

module.exports = logger;
