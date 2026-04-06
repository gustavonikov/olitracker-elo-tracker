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
    return window.outerHeight > 0 && window.outerHeight === window.innerHeight;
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
   */
  static runTikTokDiagnostics() {
    if (!this.isTikTokStudio()) return;

    const keys = Object.keys(window).filter(k => 
      /tik|live|stream|tt|byte/i.test(k)
    );
    
    console.log('[TikTok Debug] Relevant Keys:', keys);
    console.log('[TikTok Debug] window.electron:', window.electron);
    console.log('[TikTok Debug] window.__tiktok__:', window.__tiktok__);
    console.log('[TikTok Debug] window.TTLiveStudio:', window.TTLiveStudio);
    
    try {
      const allKeys = Object.getOwnPropertyNames(window);
      console.log('[TikTok Debug] All Property Names:', JSON.stringify(allKeys));
    } catch (e) {
      console.warn('[TikTok Debug] Failed to stringify keys:', e);
    }
  }
}

// Global Bridge for legacy/inline scripts and backward compatibility
window.EnvironmentService = EnvironmentService;
window.isStreamingEnv = () => EnvironmentService.isStreamingEnv();
