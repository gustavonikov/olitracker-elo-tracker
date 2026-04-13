/**
 * Telemetry Service (v7.5)
 * Centralizes GA4 (Google Analytics) and Vercel Web Analytics.
 * Evaluates behavioral tracking while enforcing Telemetry Shielding (Security Skill).
 */

const GA_MEASUREMENT_ID = 'G-9GL6R8WGTH';

const isLocal = window.location.hostname === 'localhost' ||
  window.location.hostname === '127.0.0.1' ||
  window.location.hostname.startsWith('192.168.');

(function initTelemetry() {
  try {
    if (isLocal) {
      console.log('%c[Telemetry] 🔒 Silent Mode: Local environment detected. Tracking disabled.', 'color: #8b5cf6; font-weight: bold;');

      // Define dummy providers for safety during local dev
      window.gtag = function () { console.log('[Telemetry] 🔬 (Debug Mode) GA Event:', ...arguments); };
      window.va = function () { console.log('[Telemetry] 🔬 (Debug Mode) Vercel Event:', ...arguments); };
      return;
    }

    // 1. Initialize GA4 (Global Site Tag)
    if (!window.gtag) {
      const gaScript = document.createElement('script');
      gaScript.async = true;
      gaScript.src = `https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`;
      document.head.appendChild(gaScript);

      window.dataLayer = window.dataLayer || [];
      window.gtag = function () { dataLayer.push(arguments); };
      gtag('js', new Date());
      gtag('config', GA_MEASUREMENT_ID, {
        page_title: document.title,
        send_page_view: true,
        cookie_flags: 'SameSite=None;Secure'
      });
    }

    // 2. Initialize Vercel Analytics
    if (!window.va) {
      window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };
      const vcScript = document.createElement('script');
      vcScript.defer = true;
      vcScript.src = '/_vercel/insights/script.js';
      document.head.appendChild(vcScript);
    }

    console.log('[Telemetry] 📊 Integrated providers initialized successfully.');
  } catch (err) {
    console.error('[Telemetry] ❌ Initialization failed:', err);
  }
})();

/**
 * Universal Tracking Helper
 * Enforces security by stripping metadata according to Production Hardening guidelines. (V7.5)
 *
 * @example
 * trackTrackerEvent('search_player', { username: 'nikov', trigger: 'manual' });
 *
 * @param {string} eventName - The semantic name of the event (snake_case).
 * @param {Object} [eventParams={}] - Optional metadata for the event.
 * @returns {void}
 */
window.trackTrackerEvent = function (eventName, eventParams = {}) {
  // [SECURITY GUARD: TELEMETRY SHIELDING] 
  // Ensure we never leak roles or permissions to third-party dashboards.
  const secureParams = { ...eventParams };
  delete secureParams.role;
  delete secureParams.permissions;
  delete secureParams.scope;

  if (typeof gtag === 'function') {
    gtag('event', eventName, {
      project: 'NikovTracker',
      ...secureParams
    });
  }

  // Vercel handles standard page views and web vitals automatically, 
  // but we can push custom events if necessary.
};
