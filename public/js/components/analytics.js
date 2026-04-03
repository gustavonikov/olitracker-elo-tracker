/**
 * GA4 Initialization and Event Tracking Utility
 * Measurement ID: G-9GL6R8WGTH
 */

const GA_MEASUREMENT_ID = 'G-9GL6R8WGTH';

// 1. Environment Check (Privacy & Data Integrity)
const isLocal = window.location.hostname === 'localhost' || 
                 window.location.hostname === '127.0.0.1' || 
                 window.location.hostname.startsWith('192.168.');

// 2. Inject GTAG.js (Only if not local)
(function() {
  if (window.gtag) return;

  if (isLocal) {
    console.log('%c[Analytics] 🔒 Silent Mode: Local environment detected. Tracking disabled.', 'color: #8b5cf6; font-weight: bold;');
    // Define dummy gtag for safety
    window.gtag = function() { console.log('[Analytics] 🔬 (Debug Mode) Event pushed:', arguments); };
    return;
  }

  const script = document.createElement('script');
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`;
  document.head.appendChild(script);

  window.dataLayer = window.dataLayer || [];
  window.gtag = function() { dataLayer.push(arguments); };
  gtag('js', new Date());
  gtag('config', GA_MEASUREMENT_ID, {
    page_title: document.title,
    send_page_view: true,
    cookie_flags: 'SameSite=None;Secure'
  });

  console.log(`[Analytics] 📊 GA4 initialized with ID: ${GA_MEASUREMENT_ID}`);
})();

/**
 * Global Tracking Helper
 * @param {string} eventName 
 * @param {Object} eventParams 
 */
window.trackTrackerEvent = function(eventName, eventParams = {}) {
  if (typeof gtag !== 'function') {
    console.warn('[Analytics] ⚠️ gtag not ready for event:', eventName);
    return;
  }

  gtag('event', eventName, {
    project: 'NikovTracker',
    ...eventParams
  });
};
