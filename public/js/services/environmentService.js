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
    return navigator.userAgent.includes('Streamlabs');
  }

  /**
   * Detects if running inside TikTok Live Studio.
   */
  static isTikTokStudio() {
    return navigator.userAgent.includes('TikTokLIVEStudio');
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
    const urlParams = new URLSearchParams(window.location.search);
    const isPlatformExplicit = ['twitch', 'tiktok'].includes(urlParams.get('platform')?.toLowerCase());
    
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
  static async runTikTokDiagnostics() {
    if (!this.isTikTokStudio()) return;

    const urlParams = new URLSearchParams(window.location.search);
    const context = {
      username: urlParams.get('name'),
      platform: urlParams.get('platform') || 'tiktok',
      userAgent: navigator.userAgent
    };

    const log = (msg, level = 'INFO', data = null) => {
      console[level.toLowerCase()](`[TikTok Debug] ${msg}`, data || '');
      this.sendRemoteLog(level, msg, { ...context, data });
    };

    const keys = Object.keys(window).filter(k =>
      /tik|live|stream|tt|byte/i.test(k)
    );

    log(`Relevant Keys: ${keys.join(', ')}`, 'INFO', { keys });
    log(`window.electron: ${!!window.electron}`, 'INFO', { hasElectron: !!window.electron });
    log(`window.__tiktok__: ${!!window.__tiktok__}`, 'INFO', { hasTiktok: !!window.__tiktok__ });
    log(`window.TTLiveStudio: ${!!window.TTLiveStudio}`, 'INFO', { hasTTStudio: !!window.TTLiveStudio });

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
      const urlParams = new URLSearchParams(window.location.search);
      const payload = {
        level,
        message,
        context,
        username: context.username || urlParams.get('name'),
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
