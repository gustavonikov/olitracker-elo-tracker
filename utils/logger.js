const pino = require('pino');

// Enhanced detection for Vercel environment vs Local
const isVercel = !!process.env.VERCEL;

let logger;

if (isVercel) {
  // VERCEL PRODUCTION: Restore "Nikov Style" (Pure Strings)
  // This removes all JSON noise (pid, level, time) and shows only the message,
  // making it much easier to read at a glance in the Vercel dashboard.
  logger = {
    info: (msg, meta) => console.log(msg, meta || ''),
    warn: (msg, meta) => console.warn(msg, meta || ''),
    error: (msg, meta) => console.error(msg, meta || ''),
    debug: (msg, meta) => console.debug(msg, meta || '')
  };
} else {
  logger = pino({
    level: process.env.LOG_LEVEL || 'info',
    transport: {
      target: 'pino-pretty',
      options: {
        colorize: true,
        translateTime: 'SYS:HH:MM:ss',
        ignore: 'pid,hostname'
      }
    }
  });
}

module.exports = logger;
