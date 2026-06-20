/**
 * EnvironmentService - Handles detection of streaming software and browser environments.
 * Follows DRY and Single Responsibility principles.
 */
class EnvironmentService {
  /**
   * Detects if running inside OBS Studio.
   */
  static isOBS() {
    return !!window.obsstudio || navigator.userAgent.includes('OBS');
  }

  /**
   * Detects if running inside Streamlabs Desktop.
   * Note: Streamlabs often exposes OBS objects as well.
   */
  static isStreamlabs() {
    return navigator.userAgent.includes('Streamlabs') || navigator.userAgent.includes('SLD');
  }

  /**
   * Detects if running inside TikTok Live Studio.
   */
  static isTikTokStudio() {
    return navigator.userAgent.includes('TikTokLIVEStudio') || !!window.ttwebview;
  }

  /**
   * Checks for a "Chromeless" window (no browser UI), typical in streaming software overlays.
   */
  static isChromeless() {
    return (window.outerHeight > 0 && window.outerHeight === window.innerHeight) || window.outerHeight === 0;
  }

  /**
   * Detects if the current environment is a streaming software (OBS, Streamlabs, TikTok, etc.)
   * or a platform-explicit chromeless window.
   */
  static isStreamingEnv() {
    const search = window.NavigationService ? window.NavigationService.getSearch() : window.location.search;
    const urlParams = new URLSearchParams(search);
    const isPlatformExplicit = ['twitch', 'tiktok', 'youtube'].includes(urlParams.get('platform')?.toLowerCase());

    return this.isOBS() ||
           this.isStreamlabs() ||
           this.isTikTokStudio() ||
           (isPlatformExplicit && this.isChromeless());
  }

  /**
   * Detects if the visitor is a bot/automated browser.
   */
  static isBot() {
    return navigator.webdriver === true;
  }

  /**
   * Runs diagnostic logs for TikTok Live Studio to identify Proton/Electron bridged objects.
   * Syncs these logs with the backend for server-side visibility.
   */
  /**
   * [V4.8] Disabled: This function was intended to find TikTok Live-status keys
   * in the window object or via message bridge, but research during live streams
   * did not reveal anything useful. Preserved for future research.
   */
  static async runTikTokDiagnostics() {
    if (!this.isTikTokStudio()) return;

    // 1. Monitor system communication (Message Bridge)
    if (!window._ttBridgeMonitored) {
      window.addEventListener('message', (event) => {
        // Only log if it's likely a system message (ignore standard UI noise if any)
        this.sendRemoteLog('DEBUG', 'TikTok Bridge Message', {
          origin: event.origin,
          data: event.data
        });
      });
      window._ttBridgeMonitored = true;
    }

    const urlParams = new URLSearchParams(window.location.search);
    const context = {
      username: urlParams.get('id') || urlParams.get('name'),
      platform: urlParams.get('platform') || 'tiktok',
      userAgent: navigator.userAgent
    };

    const log = (msg, level = 'INFO', data = null) => {
      console[level.toLowerCase()](`[TikTok Debug] ${msg}`, data || '');
      this.sendRemoteLog(level, msg, { ...context, ...data });
    };

    // 2. Intelligent Filtering: Only capture keys that are NOT ours
    const ourKeys = [
      'isStreamingEnv', 'isStreamingActive', 'getTopPlayers', 'fetchOverlayData',
      'EnvironmentService', 'StorageService', 'updateOverlay', 'runRefreshLoop',
      'restoreLastValidState', '_lastStreamState', 'eloMemory', 'app'
    ];

    const tiktokKeys = Object.keys(window).filter(k =>
      /tik|live|stream|tt|byte/i.test(k) && !ourKeys.includes(k)
    );

    log(`TikTok-Specific Keys: ${tiktokKeys.join(', ')}`, 'INFO', { tiktokKeys });
    log(`window.ttwebview detected: ${!!window.ttwebview}`, 'INFO', { hasTTWebView: !!window.ttwebview });

    // 3. Deep Inspection of ttwebview (if exists)
    if (window.ttwebview) {
      try {
        const ttProps = Object.getOwnPropertyNames(window.ttwebview);
        log('ttwebview Properties Found', 'INFO', { properties: ttProps });

        // Capture prototype (where methods usually live)
        const proto = Object.getPrototypeOf(window.ttwebview);
        if (proto && proto !== Object.prototype) {
          const protoProps = Object.getOwnPropertyNames(proto);
          log('ttwebview Prototype Methods', 'INFO', { methods: protoProps });
        }
      } catch (e) {
        log(`Failed to inspect ttwebview: ${e.message}`, 'WARN');
      }
    }

    try {
      const allKeys = Object.getOwnPropertyNames(window);
      log('Enumerated All Property Names', 'INFO', { keyCount: allKeys.length });
    } catch (e) {
      log(`Failed to stringify keys: ${e.message}`, 'WARN');
    }
  }

  /**
   * Sends a log message to the backend telemetry endpoint.
   * @param {string} level - 'INFO', 'WARN', 'ERROR'
   * @param {string} message - The message to log
   * @param {object} context - Additional metadata (username, platform, etc.)
   */
  static async sendRemoteLog(level, message, context = {}) {
    try {
      const search = window.NavigationService ? window.NavigationService.getSearch() : window.location.search;
      const urlParams = new URLSearchParams(search);
      const payload = {
        level,
        message,
        context,
        username: context.username || urlParams.get('id') || urlParams.get('name'),
        platform: context.platform || urlParams.get('platform')
      };

      fetch('/api/telemetry/log', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        keepalive: true // Ensure it sends even if page is closing
      }).catch(() => { }); // Silent fail to avoid disrupting the UI
    } catch {
      // Ignore errors in the logger itself
    }
  }
}

// Global Bridge for legacy/inline scripts and backward compatibility
window.EnvironmentService = EnvironmentService;
window.isStreamingEnv = () => EnvironmentService.isStreamingEnv();
