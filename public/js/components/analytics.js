/**
 * GA4 Initialization and Event Tracking Utility
 * Measurement ID: G-9GL6R8WGTH
 */

const GA_MEASUREMENT_ID = 'G-9GL6R8WGTH';

// 1. Inject GTAG.js
(function() {
  // Prevent double injection
  if (window.gtag) return;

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
