/**
 * Audit Logger Utility for Detective Mode.
 * Extracts and logs metadata from requests to identify bot patterns.
 */
const auditLogger = {
  /**
   * Middleware to log advanced metadata for API and Overlay requests.
   */
  logDetectiveMetadata: (req, res, next) => {
    const isApi = req.url.startsWith('/api');
    const isOverlay = req.url.includes('overlay.html');

    if (isApi || isOverlay) {
      const ip = req.headers['x-forwarded-for'] || req.socket.remoteAddress;
      const ua = req.headers['user-agent'] || 'NONE';
      const referer = req.headers['referer'] || 'DIRECT';
      const hints = req.headers['sec-ch-ua'] || 'NO_HINTS';
      
      console.log(`[🕵️ DETECTIVE] ${req.method} ${req.url} | IP: ${ip} | UA: ${ua} | Hints: ${hints} | Ref: ${referer}`);
    }
    
    next();
  }
};

module.exports = auditLogger;
