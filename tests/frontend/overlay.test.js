/**
 * @jest-environment jsdom
 */

describe('OBS Overlay Logic (overlay.js)', () => {
  let originalFetch;

  beforeEach(() => {
    jest.resetModules();

    window.EnvironmentService = {
      isStreamingEnv: jest.fn(() => true),
      isBot: jest.fn(() => false),
      sendRemoteLog: jest.fn()
    };
    window.StorageService = {
      getCache: jest.fn(() => null),
      saveCache: jest.fn()
    };
    window.NavigationService = {
      getSearch: jest.fn(() => '?id=test-epic-id&token=test-jwt'),
      getPathname: jest.fn(() => '/'),
      redirectToLogin: jest.fn()
    };

    originalFetch = global.fetch;
    global.fetch = jest.fn();

    document.body.innerHTML = `
      <div id="wrapper-classic-h" class="overlay-version-wrapper">
        <div id="overlay-classic-h" class="overlay-container classic-h hidden"></div>
      </div>
      <div id="wrapper-classic-v" class="overlay-version-wrapper">
        <div id="overlay-classic-v" class="overlay-container classic-v hidden"></div>
      </div>
      <div id="wrapper-simplified-h" class="overlay-version-wrapper">
        <div id="overlay-simplified-h" class="overlay-container simplified-h hidden"></div>
      </div>
      <div id="wrapper-simplified-v" class="overlay-version-wrapper">
        <div id="overlay-simplified-v" class="overlay-container simplified-v hidden"></div>
      </div>
      <div id="wrapper-yamamoto-h" class="overlay-version-wrapper">
        <div id="overlay-yamamoto-h" class="overlay-container yamamoto-h hidden"></div>
      </div>
      <div id="wrapper-yamamoto-v" class="overlay-version-wrapper">
        <div id="overlay-yamamoto-v" class="overlay-container yamamoto-v hidden"></div>
      </div>
      <div id="wrapper-gokudera-h" class="overlay-version-wrapper">
        <div id="overlay-gokudera-h" class="overlay-container gokudera-h hidden"></div>
      </div>
      <div id="wrapper-gokudera-v" class="overlay-version-wrapper">
        <div id="overlay-gokudera-v" class="overlay-container gokudera-v hidden"></div>
      </div>
      <div id="wrapper-tsuna-h" class="overlay-version-wrapper">
        <div id="overlay-tsuna-h" class="overlay-container tsuna-h hidden"></div>
      </div>
      <div id="wrapper-tsuna-v" class="overlay-version-wrapper">
        <div id="overlay-tsuna-v" class="overlay-container tsuna-v hidden"></div>
      </div>
      <div id="wrapper-lambo-h" class="overlay-version-wrapper">
        <div id="overlay-lambo-h" class="overlay-container lambo-h hidden"></div>
      </div>
      <div id="wrapper-lambo-v" class="overlay-version-wrapper">
        <div id="overlay-lambo-v" class="overlay-container lambo-v hidden"></div>
      </div>
      <div id="wrapper-ryohei-h" class="overlay-version-wrapper">
        <div id="overlay-ryohei-h" class="overlay-container ryohei-h hidden"></div>
      </div>
      <div id="wrapper-ryohei-v" class="overlay-version-wrapper">
        <div id="overlay-ryohei-v" class="overlay-container ryohei-v hidden"></div>
      </div>
      <div id="wrapper-mukuro-h" class="overlay-version-wrapper">
        <div id="overlay-mukuro-h" class="overlay-container mukuro-h hidden"></div>
      </div>
      <div id="wrapper-mukuro-v" class="overlay-version-wrapper">
        <div id="overlay-mukuro-v" class="overlay-container mukuro-v hidden"></div>
      </div>
      <div id="wrapper-hibari-h" class="overlay-version-wrapper">
        <div id="overlay-hibari-h" class="overlay-container hibari-h hidden"></div>
      </div>
      <div id="wrapper-hibari-v" class="overlay-version-wrapper">
        <div id="overlay-hibari-v" class="overlay-container hibari-v hidden"></div>
      </div>
      <div id="wrapper-winterfest-h" class="overlay-version-wrapper">
        <div id="overlay-winterfest-h" class="overlay-container winterfest-h hidden"></div>
      </div>
      <div id="wrapper-winterfest-v" class="overlay-version-wrapper">
        <div id="overlay-winterfest-v" class="overlay-container winterfest-v hidden"></div>
      </div>
      <div id="wrapper-frostbite-h" class="overlay-version-wrapper">
        <div id="overlay-frostbite-h" class="overlay-container frostbite-h hidden"></div>
      </div>
      <div id="wrapper-frostbite-v" class="overlay-version-wrapper">
        <div id="overlay-frostbite-v" class="overlay-container frostbite-v hidden"></div>
      </div>
      <div id="wrapper-giftbox-h" class="overlay-version-wrapper">
        <div id="overlay-giftbox-h" class="overlay-container giftbox-h hidden"></div>
      </div>
      <div id="wrapper-giftbox-v" class="overlay-version-wrapper">
        <div id="overlay-giftbox-v" class="overlay-container giftbox-v hidden"></div>
      </div>
      <div id="wrapper-xmas-night-h" class="overlay-version-wrapper">
        <div id="overlay-xmas-night-h" class="overlay-container xmas-night-h hidden"></div>
      </div>
      <div id="wrapper-xmas-night-v" class="overlay-version-wrapper">
        <div id="overlay-xmas-night-v" class="overlay-container xmas-night-v hidden"></div>
      </div>
      <div id="wrapper-silent-night-h" class="overlay-version-wrapper">
        <div id="overlay-silent-night-h" class="overlay-container silent-night-h hidden"></div>
      </div>
      <div id="wrapper-silent-night-v" class="overlay-version-wrapper">
        <div id="overlay-silent-night-v" class="overlay-container silent-night-v hidden"></div>
      </div>
    `;

    HTMLCanvasElement.prototype.getContext = jest.fn(() => ({
      clearRect: jest.fn(),
      beginPath: jest.fn(),
      closePath: jest.fn(),
      moveTo: jest.fn(),
      lineTo: jest.fn(),
      quadraticCurveTo: jest.fn(),
      bezierCurveTo: jest.fn(),
      fillText: jest.fn(),
      createImageData: jest.fn((w, h) => ({ data: new Uint8ClampedArray(w * h * 4) })),
      putImageData: jest.fn(),
      drawImage: jest.fn(),
      stroke: jest.fn(),
      strokeRect: jest.fn(),
      fill: jest.fn(),
      fillRect: jest.fn(),
      arc: jest.fn(),
      ellipse: jest.fn(),
      rect: jest.fn(),
      clip: jest.fn(),
      save: jest.fn(),
      restore: jest.fn(),
      translate: jest.fn(),
      rotate: jest.fn(),
      scale: jest.fn(),
      setLineDash: jest.fn(),
      createLinearGradient: jest.fn(() => ({ addColorStop: jest.fn() })),
      createRadialGradient: jest.fn(() => ({ addColorStop: jest.fn() })),
      setTransform: jest.fn()
    }));
    window.requestAnimationFrame = jest.fn((cb) => setTimeout(() => cb(Date.now()), 16));
    window.cancelAnimationFrame = jest.fn((id) => clearTimeout(id));
    localStorage.clear();

    jest.useFakeTimers();

    require('../../public/js/utils');
    require('../../public/js/overlay');
  });

  afterEach(() => {
    global.fetch = originalFetch;
    delete HTMLCanvasElement.prototype.getContext;
    jest.useRealTimers();
    jest.clearAllMocks();
  });

  describe('Error States & Ghost Mode', () => {
    test('renderErrorState hides body in OBS environment', () => {
      window.obsstudio = { getStatus: jest.fn() };
      window.renderErrorState({ title: 'Forbidden', message: 'No access', hint: 'Check token', color: 'red' });
      expect(document.body.style.visibility).toBe('hidden');
      delete window.obsstudio;
    });

    test('fetchOverlayData handles 403 (Ghost Mode) by stopping loop', async () => {
      global.fetch.mockResolvedValue({
        status: 403,
        ok: false,
        json: async () => ({ action: 'relogin' })
      });

      const result = await window.fetchOverlayData();
      expect(result).toBeNull();
      expect(document.body.innerHTML).toContain('Session Expired');
    });

    test('fetchOverlayData handles 503 (Lockdown) by returning cooldown', async () => {
      global.fetch.mockResolvedValue({
        status: 503,
        ok: false,
        json: async () => ({ error: 'Lockdown', cooldown: 60000, hibernation: true })
      });

      const result = await window.fetchOverlayData();
      expect(result).toBe(60000);
      expect(document.body.innerHTML).toContain('SYSTEM THROTTLED');
    });

    test('fetchOverlayData handles generic 503 (Upstream Timeout) as a normal error', async () => {
      global.fetch.mockResolvedValue({
        status: 503,
        ok: false,
        json: async () => ({ error: 'Service Unavailable', hibernation: false })
      });
      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      const result = await window.fetchOverlayData();

      expect(result).toBeUndefined();
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('[OBS Overlay] Fetch error:'),
        expect.any(Error)
      );

      consoleErrorSpy.mockRestore();
    });

    test('fetchOverlayData handles 401 (Session Expired)', async () => {
      global.fetch.mockResolvedValue({
        status: 401,
        ok: false,
        json: async () => ({ reason: 'expired' })
      });

      const result = await window.fetchOverlayData();
      expect(result).toBeNull();
      expect(window.NavigationService.redirectToLogin).toHaveBeenCalled();
    });
  });

  describe('UI Rendering & Failsafes', () => {
    test('updateOverlay applies correct classes for ELO gain/loss', () => {
      const mockData = {
        username: 'Nikov',
        days: [{
          currentElo: 1200,
          rank: 'Gold #1',
          netChange: '+25',
          label: 'Today'
        }]
      };

      window.updateOverlay(mockData);
      const eloGain = document.querySelector('.o-elo-daily');
      expect(eloGain.textContent).toContain('+25');
      expect(eloGain.classList.contains('negative')).toBe(false);

      mockData.days[0].netChange = '-10';
      window.updateOverlay(mockData);
      expect(document.querySelector('.o-elo-daily').classList.contains('negative')).toBe(true);
    });

    test('updateOverlay: bare "0" string renders as +0 TODAY in positive style (not gray fallback)', () => {
      const mockData = {
        username: 'Player',
        days: [{
          currentElo: 94072,
          rank: '#1 Unreal',
          netChange: '0',
          label: 'Today'
        }]
      };

      window.updateOverlay(mockData);
      const eloDaily = document.querySelector('.o-elo-daily');
      expect(eloDaily).not.toBeNull();
      expect(eloDaily.textContent).toContain('+0');
      expect(eloDaily.classList.contains('negative')).toBe(false);
    });

    test('updateOverlay: rank #1 Unreal renders crown icon and adds is-number-one class', () => {
      const mockData = {
        username: 'Nikov',
        days: [{
          currentElo: 94072,
          rank: '#1 Unreal',
          netChange: '+50',
          label: 'Today'
        }]
      };

      window.updateOverlay(mockData);
      const container = document.getElementById('overlay-classic-h');
      expect(container.classList.contains('is-number-one')).toBe(true);
      expect(container.querySelector('.o-rank-icon')).not.toBeNull();
    });

    test('updateOverlay: rank #10 Unreal does NOT render crown (false-positive regression guard)', () => {
      const mockData = {
        username: 'Nikov',
        days: [{
          currentElo: 77307,
          rank: '#10 Unreal',
          netChange: '+57',
          label: 'Today'
        }]
      };

      window.updateOverlay(mockData);
      const container = document.getElementById('overlay-classic-h');
      expect(container.classList.contains('is-number-one')).toBe(false);
      expect(container.querySelector('.o-rank-icon')).toBeNull();
    });

    test('updateOverlay: rank #10 Unreal (≤ 500) applies is-elite-500 to container', () => {
      const mockData = {
        username: 'Nikov',
        days: [{ currentElo: 77307, rank: '#10 Unreal', netChange: '+57', label: 'Today' }]
      };

      window.updateOverlay(mockData);
      const container = document.getElementById('overlay-classic-h');
      expect(container.classList.contains('is-elite-500')).toBe(true);
    });

    test('updateOverlay: rank #501 Unreal (> 500) does NOT apply is-elite-500', () => {
      const mockData = {
        username: 'Nikov',
        days: [{ currentElo: 12000, rank: '#501 Unreal', netChange: '+10', label: 'Today' }]
      };

      window.updateOverlay(mockData);
      const container = document.getElementById('overlay-classic-h');
      expect(container.classList.contains('is-elite-500')).toBe(false);
    });

    test('updateOverlay: rank without number (no #) does NOT apply is-elite-500', () => {
      const mockData = {
        username: 'Nikov',
        days: [{ currentElo: 5000, rank: 'Unreal', netChange: '+5', label: 'Today' }]
      };

      window.updateOverlay(mockData);
      const container = document.getElementById('overlay-classic-h');
      expect(container.classList.contains('is-elite-500')).toBe(false);
    });

    test('updateOverlay: classic-h uses headerRank and headerElo over stale match-history rank and ELO', () => {
      const mockData = {
        username: 'Nikov',
        headerRank: '#5 Unreal',
        headerElo: 4738,
        days: [{ currentElo: 4706, rank: '#7 Unreal', netChange: '+962', label: 'Today' }]
      };

      window.updateOverlay(mockData);

      const container = document.getElementById('overlay-classic-h');
      expect(container.querySelector('.o-rank-badge').textContent).toContain('#5 Unreal');
      expect(container.querySelector('.o-elo-main').textContent).toContain('4738');
      expect(container.querySelector('.o-elo-daily').textContent).toContain('+962');
    });

    test('?layout=hibari-h renders native hibari-h Cloud Flame layout', () => {
      window.NavigationService.getSearch.mockReturnValue('?id=test-epic-id&token=test-jwt&layout=hibari-h');
      jest.resetModules();
      require('../../public/js/utils');
      require('../../public/js/overlay');

      window.updateOverlay({
        username: 'HibariH',
        headerRank: '#10 Unreal',
        headerElo: 1500,
        days: [{ currentElo: 1500, rank: '#10 Unreal', netChange: '+25', label: 'Today' }]
      });

      const container = document.getElementById('overlay-hibari-h');
      expect(container.classList.contains('hidden')).toBe(false);
      expect(container.classList.contains('is-elite-500')).toBe(false);
      expect(container.querySelector('.hibari-canvas')).not.toBeNull();
      expect(container.querySelectorAll('.o-rank-echo[aria-hidden="true"]')).toHaveLength(2);
      expect(document.getElementById('overlay-classic-h').classList.contains('hidden')).toBe(true);
    });

    test('?layout=hibari-v renders native hibari-v Cloud Flame layout', () => {
      window.NavigationService.getSearch.mockReturnValue('?id=test-epic-id&token=test-jwt&layout=hibari-v');
      jest.resetModules();
      require('../../public/js/utils');
      require('../../public/js/overlay');

      window.updateOverlay({
        username: 'HibariV',
        headerRank: '#12 Unreal',
        headerElo: 1600,
        days: [{ currentElo: 1600, rank: '#12 Unreal', netChange: '+15', label: 'Today' }]
      });

      const container = document.getElementById('overlay-hibari-v');
      expect(container.classList.contains('hidden')).toBe(false);
      expect(container.querySelector('.hibari-canvas')).not.toBeNull();
      expect(container.querySelector('.o-divider-h')).not.toBeNull();
      expect(document.getElementById('overlay-classic-v').classList.contains('hidden')).toBe(true);
    });
  });

  describe('Session Start ELO — localStorage persistence', () => {
    const todayUtc = new Date().toISOString().split('T')[0];

    beforeEach(() => {
      localStorage.clear();
    });

    test('saves headerElo when no matches today and no yesterday with matches', () => {
      const mockData = {
        username: 'Nikov',
        headerElo: 75100,
        days: [
          { currentElo: 75100, rank: '#4 Unreal', netChange: '+0', label: 'Today', entries: [] },
          { currentElo: 75100, rank: '#4 Unreal', netChange: '+0', label: 'Yesterday', entries: [] }
        ]
      };

      window.updateOverlay(mockData);

      const saved = JSON.parse(localStorage.getItem('overlay_session_start_elo'));
      expect(saved).not.toBeNull();
      expect(saved.elo).toBe(75100);
      expect(saved.date).toBe(todayUtc);
    });

    test('does NOT save when matches already exist today (entries.length > 0)', () => {
      const mockData = {
        username: 'Nikov',
        headerElo: 75399,
        days: [
          { currentElo: 75399, rank: '#4 Unreal', netChange: '+141', label: 'Today', entries: ['+70|8|88|Victory (Duos)'] }
        ]
      };

      window.updateOverlay(mockData);

      expect(localStorage.getItem('overlay_session_start_elo')).toBeNull();
    });

    test('does NOT save when yesterday bucket has ranked matches', () => {
      const mockData = {
        username: 'Nikov',
        headerElo: 75100,
        days: [
          { currentElo: 75100, rank: '#4 Unreal', netChange: '+0', label: 'Today', entries: [] },
          { currentElo: 74200, rank: '#5 Unreal', netChange: '+300', label: 'Yesterday', entries: ['+100|5|40|Victory (Duos)'] }
        ]
      };

      window.updateOverlay(mockData);

      expect(localStorage.getItem('overlay_session_start_elo')).toBeNull();
    });

    test('does NOT overwrite an already-saved entry for today', () => {
      localStorage.setItem('overlay_session_start_elo', JSON.stringify({ date: todayUtc, elo: 75000 }));

      const mockData = {
        username: 'Nikov',
        headerElo: 75100,
        days: [
          { currentElo: 75100, rank: '#4 Unreal', netChange: '+0', label: 'Today', entries: [] }
        ]
      };

      window.updateOverlay(mockData);

      const saved = JSON.parse(localStorage.getItem('overlay_session_start_elo'));
      expect(saved.elo).toBe(75000);
    });

    test('fetchOverlayData appends sessionStartElo to URL when saved for today', async () => {
      localStorage.setItem('overlay_session_start_elo', JSON.stringify({ date: todayUtc, elo: 75000 }));

      global.fetch.mockResolvedValue({
        status: 200,
        ok: true,
        json: async () => ({
          username: 'testplayer',
          days: [{ currentElo: 1100, rank: 'Gold #1', netChange: '+50', label: 'Today', entries: [] }],
          overlayConfig: { forceNextPoll: 30000 }
        })
      });

      await window.fetchOverlayData();

      const calledUrl = global.fetch.mock.calls[0][0];
      expect(calledUrl).toContain('sessionStartElo=75000');
    });

    test('fetchOverlayData does NOT append sessionStartElo when localStorage is empty', async () => {
      global.fetch.mockResolvedValue({
        status: 200,
        ok: true,
        json: async () => ({
          username: 'testplayer',
          days: [{ currentElo: 1100, rank: 'Gold #1', netChange: '+50', label: 'Today', entries: [] }],
          overlayConfig: { forceNextPoll: 30000 }
        })
      });

      await window.fetchOverlayData();

      const calledUrl = global.fetch.mock.calls[0][0];
      expect(calledUrl).not.toContain('sessionStartElo');
    });

    test('fetchOverlayData removes stale entry and does NOT send it when date is yesterday', async () => {
      const yesterday = new Date();
      yesterday.setUTCDate(yesterday.getUTCDate() - 1);
      const yesterdayStr = yesterday.toISOString().split('T')[0];
      localStorage.setItem('overlay_session_start_elo', JSON.stringify({ date: yesterdayStr, elo: 74000 }));

      global.fetch.mockResolvedValue({
        status: 200,
        ok: true,
        json: async () => ({
          username: 'testplayer',
          days: [{ currentElo: 1100, rank: 'Gold #1', netChange: '+50', label: 'Today', entries: [] }],
          overlayConfig: { forceNextPoll: 30000 }
        })
      });

      await window.fetchOverlayData();

      const calledUrl = global.fetch.mock.calls[0][0];
      expect(calledUrl).not.toContain('sessionStartElo');
      expect(localStorage.getItem('overlay_session_start_elo')).toBeNull();
    });
  });

  describe('Ranked Reload Mode Support', () => {
    test('fetchOverlayData forwards &mode=reload when mode=reload is in URL', async () => {
      window.NavigationService.getSearch.mockReturnValue('?id=test-epic-id&token=test-jwt&mode=reload');
      jest.resetModules();
      require('../../public/js/utils');
      require('../../public/js/overlay');

      global.fetch.mockResolvedValue({
        status: 200,
        ok: true,
        json: async () => ({
          username: 'reloadplayer',
          mode: 'reload',
          days: [{ currentElo: 40000, rank: '#1 Unreal', netChange: '+50', label: 'Today', entries: [] }],
          overlayConfig: { forceNextPoll: 30000 }
        })
      });

      await window.fetchOverlayData();

      const calledUrl = global.fetch.mock.calls[0][0];
      expect(calledUrl).toContain('&mode=reload');
    });

    test('fetchOverlayData omits &mode= when mode is absent (defaults to BR)', async () => {
      window.NavigationService.getSearch.mockReturnValue('?id=test-epic-id&token=test-jwt');
      jest.resetModules();
      require('../../public/js/utils');
      require('../../public/js/overlay');

      global.fetch.mockResolvedValue({
        status: 200,
        ok: true,
        json: async () => ({
          username: 'brplayer',
          mode: 'br',
          days: [{ currentElo: 75000, rank: '#4 Unreal', netChange: '+50', label: 'Today', entries: [] }],
          overlayConfig: { forceNextPoll: 30000 }
        })
      });

      await window.fetchOverlayData();

      const calledUrl = global.fetch.mock.calls[0][0];
      expect(calledUrl).not.toContain('&mode=');
    });

    test('Reload mode isolates sessionStartElo into overlay_session_start_elo_reload', () => {
      window.NavigationService.getSearch.mockReturnValue('?id=test-epic-id&token=test-jwt&mode=reload');
      jest.resetModules();
      require('../../public/js/utils');
      require('../../public/js/overlay');

      const mockData = {
        username: 'ReloadPro',
        mode: 'reload',
        headerElo: 42000,
        days: [
          { currentElo: 42000, rank: '#5 Unreal', netChange: '+0', label: 'Today', entries: [] }
        ]
      };

      window.updateOverlay(mockData);

      const reloadSession = JSON.parse(localStorage.getItem('overlay_session_start_elo_reload'));
      expect(reloadSession).not.toBeNull();
      expect(reloadSession.elo).toBe(42000);
      expect(localStorage.getItem('overlay_session_start_elo')).toBeNull();
    });

    test('Reload mode namespaces client-side cache and UI persistence cache', () => {
      window.NavigationService.getSearch.mockReturnValue('?id=test-epic-id&token=test-jwt&mode=reload');
      jest.resetModules();
      require('../../public/js/utils');
      require('../../public/js/overlay');

      const mockData = {
        username: 'ReloadPro',
        mode: 'reload',
        headerElo: 42000,
        days: [
          { currentElo: 42000, rank: '#5 Unreal', netChange: '+150', label: 'Today', entries: ['+150|5|35|Victory'] }
        ]
      };

      window.updateOverlay(mockData);

      expect(localStorage.getItem('overlay_last_valid_state_reload_reloadpro')).not.toBeNull();
      expect(localStorage.getItem('overlay_last_valid_state_reloadpro')).toBeNull();
    });
  });

  describe('Simplified Layouts', () => {
    test('simplified-h renders rank and ELO but NO daily gain', () => {
      window.NavigationService.getSearch.mockReturnValue('?id=test-epic-id&token=test-jwt&layout=simplified-h');
      jest.resetModules();
      require('../../public/js/utils');
      require('../../public/js/overlay');

      window.renderSimplifiedH(
        document.getElementById('overlay-simplified-h'),
        { rankDisplay: '#4 UNREAL', rankClass: 'rank-unreal', currentElo: 55092, isNumberOne: false }
      );

      const container = document.getElementById('overlay-simplified-h');
      expect(container.querySelector('.o-rank-badge')).not.toBeNull();
      expect(container.querySelector('.o-elo-main').textContent).toContain('55092');
      expect(container.querySelector('.o-elo-daily')).toBeNull();
      expect(container.querySelector('.o-next-rank')).toBeNull();
    });

    test('simplified-v renders rank and ELO but NO next rank and NO daily gain', () => {
      window.renderSimplifiedV(
        document.getElementById('overlay-simplified-v'),
        { rankDisplay: '#4 UNREAL', rankClass: 'rank-unreal', currentElo: 55092, isNumberOne: false }
      );

      const container = document.getElementById('overlay-simplified-v');
      expect(container.querySelector('.o-rank-badge')).not.toBeNull();
      expect(container.querySelector('.o-next-rank')).toBeNull();
      expect(container.querySelector('.o-elo-main').textContent).toContain('55092');
      expect(container.querySelector('.o-elo-daily')).toBeNull();
    });

    test('simplified-v renders gracefully without next rank info', () => {
      window.renderSimplifiedV(
        document.getElementById('overlay-simplified-v'),
        { rankDisplay: '#4 UNREAL', rankClass: 'rank-unreal', currentElo: 55092, isNumberOne: false }
      );

      const container = document.getElementById('overlay-simplified-v');
      expect(container.querySelector('.o-next-rank')).toBeNull();
      expect(container.querySelector('.o-elo-main').textContent).toContain('55092');
    });

    test('updateOverlay: simplified-v uses headerElo as displayed ELO and recalculates eloNeeded (profile cold)', () => {
      window.NavigationService.getSearch.mockReturnValue('?id=test-epic-id&token=test-jwt&layout=simplified-v');
      jest.resetModules();
      require('../../public/js/utils');
      require('../../public/js/overlay');

      const mockData = {
        username: 'Nikov',
        headerElo: 68937,
        nextRank: { targetElo: 69384, targetRank: '#3', eloNeeded: 608 },
        days: [{ currentElo: 68776, rank: '#4 Unreal', netChange: '+161', label: 'Today' }]
      };

      window.updateOverlay(mockData);

      const container = document.getElementById('overlay-simplified-v');
      expect(container.querySelector('.o-elo-main').textContent).toContain('68937');
      expect(container.querySelector('.o-next-rank')).toBeNull();
    });

    test('updateOverlay: simplified-v falls back to currentElo when headerElo is absent (scraper path)', () => {
      window.NavigationService.getSearch.mockReturnValue('?id=test-epic-id&token=test-jwt&layout=simplified-v');
      jest.resetModules();
      require('../../public/js/utils');
      require('../../public/js/overlay');

      const mockData = {
        username: 'Nikov',
        nextRank: { targetElo: 69384, targetRank: '#3', eloNeeded: 608 },
        days: [{ currentElo: 68776, rank: '#4 Unreal', netChange: '+161', label: 'Today' }]
      };

      window.updateOverlay(mockData);

      const container = document.getElementById('overlay-simplified-v');
      expect(container.querySelector('.o-elo-main').textContent).toContain('68776');
      expect(container.querySelector('.o-next-rank')).toBeNull();
    });

    describe('Promotion progression fallback (no ELO outside the tracked top)', () => {
      beforeEach(() => {
        window.NavigationService.getSearch.mockReturnValue('?id=test-epic-id&token=test-jwt&layout=simplified-v');
        jest.resetModules();
        require('../../public/js/utils');
        require('../../public/js/overlay');
      });

      test('updateOverlay shows "50%" when headerElo and days[0].currentElo are both 0', () => {
        window.updateOverlay({
          username: 'DeepUnreal',
          headerElo: 0,
          promotionProgression: 50,
          days: [{ currentElo: 0, rank: '#4597 Unreal', netChange: '+0', label: 'Today' }]
        });

        const container = document.getElementById('overlay-simplified-v');
        expect(container.querySelector('.o-elo-main').textContent).toBe('50%');
      });

      test('keeps "N ELO" when an ELO exists, even if promotionProgression is present', () => {
        window.updateOverlay({
          username: 'Tracked',
          headerElo: 0,
          promotionProgression: 50,
          days: [{ currentElo: 68776, rank: '#4 Unreal', netChange: '+161', label: 'Today' }]
        });

        const container = document.getElementById('overlay-simplified-v');
        expect(container.querySelector('.o-elo-main').textContent).toBe('68776 ELO');
      });

      test('keeps legacy "0 ELO" when promotionProgression is absent', () => {
        window.updateOverlay({
          username: 'NoProgress',
          headerElo: 0,
          days: [{ currentElo: 0, rank: '#4597 Unreal', netChange: '+0', label: 'Today' }]
        });

        const container = document.getElementById('overlay-simplified-v');
        expect(container.querySelector('.o-elo-main').textContent).toBe('0 ELO');
      });

      test('renderers accept promotionProgression directly (simplified-h and simplified-v)', () => {
        const payload = { rankDisplay: '#4597 UNREAL', rankClass: 'rank-unreal', currentElo: 0, promotionProgression: 50, isNumberOne: false };

        window.renderSimplifiedH(document.getElementById('overlay-simplified-h'), payload);
        window.renderSimplifiedV(document.getElementById('overlay-simplified-v'), payload);

        expect(document.getElementById('overlay-simplified-h').querySelector('.o-elo-main').textContent).toBe('50%');
        expect(document.getElementById('overlay-simplified-v').querySelector('.o-elo-main').textContent).toBe('50%');
      });
    });

    test('updateOverlay: simplified-v uses headerRank for rank display when position changes (profile cold)', () => {
      window.NavigationService.getSearch.mockReturnValue('?id=test-epic-id&token=test-jwt&layout=simplified-v');
      jest.resetModules();
      require('../../public/js/utils');
      require('../../public/js/overlay');

      const mockData = {
        username: 'Nikov',
        headerElo: 68937,
        headerRank: '#3 Unreal',
        days: [{ currentElo: 68776, rank: '#4 Unreal', netChange: '+161', label: 'Today' }]
      };

      window.updateOverlay(mockData);

      const container = document.getElementById('overlay-simplified-v');
      expect(container.querySelector('.o-rank-badge').textContent).toContain('#3 Unreal');
    });

    test('updateOverlay: simplified-v falls back to days[0].rank when headerRank is absent', () => {
      window.NavigationService.getSearch.mockReturnValue('?id=test-epic-id&token=test-jwt&layout=simplified-v');
      jest.resetModules();
      require('../../public/js/utils');
      require('../../public/js/overlay');

      const mockData = {
        username: 'Nikov',
        days: [{ currentElo: 68776, rank: '#4 Unreal', netChange: '+161', label: 'Today' }]
      };

      window.updateOverlay(mockData);

      const container = document.getElementById('overlay-simplified-v');
      expect(container.querySelector('.o-rank-badge').textContent).toContain('#4 Unreal');
    });

    test('updateOverlay: simplified-h uses headerRank and headerElo (same snapshotPayload as simplified-v)', () => {
      window.NavigationService.getSearch.mockReturnValue('?id=test-epic-id&token=test-jwt&layout=simplified-h');
      jest.resetModules();
      require('../../public/js/utils');
      require('../../public/js/overlay');

      const mockData = {
        username: 'Nikov',
        headerElo: 68937,
        headerRank: '#3 Unreal',
        days: [{ currentElo: 68776, rank: '#4 Unreal', netChange: '+161', label: 'Today' }]
      };

      window.updateOverlay(mockData);

      const container = document.getElementById('overlay-simplified-h');
      expect(container.querySelector('.o-elo-main').textContent).toContain('68937');
      expect(container.querySelector('.o-rank-badge').textContent).toContain('#3 Unreal');
    });
  });

  describe('Yamamoto Layouts', () => {
    test('yamamoto-h renders structure with rain drops and daily gain', () => {
      window.NavigationService.getSearch.mockReturnValue('?id=test-epic-id&token=test-jwt&layout=yamamoto-h');
      jest.resetModules();
      require('../../public/js/utils');
      require('../../public/js/overlay');

      const mockData = {
        username: 'Nikov',
        headerElo: 1350,
        headerRank: '#10 Unreal',
        days: [{ currentElo: 1300, rank: '#15 Unreal', netChange: '+50', label: 'Today' }]
      };

      window.updateOverlay(mockData);

      const container = document.getElementById('overlay-yamamoto-h');
      expect(container.classList.contains('hidden')).toBe(false);
      expect(container.querySelector('.o-rank-badge').textContent).toContain('#10 Unreal');
      expect(container.querySelector('.o-elo-main').textContent).toContain('1350 ELO');
      expect(container.querySelector('.o-elo-daily').textContent).toContain('+50');
      expect(container.querySelector('.rain-canvas')).not.toBeNull();
      expect(container.classList.contains('is-elite-500')).toBe(false);
      expect(container.querySelector('.rank-elite-500')).toBeNull();
    });

    test('yamamoto-v renders structure with rain drops and daily gain vertically', () => {
      window.NavigationService.getSearch.mockReturnValue('?id=test-epic-id&token=test-jwt&layout=yamamoto-v');
      jest.resetModules();
      require('../../public/js/utils');
      require('../../public/js/overlay');

      const mockData = {
        username: 'Nikov',
        headerElo: 1350,
        headerRank: '#10 Unreal',
        days: [{ currentElo: 1300, rank: '#15 Unreal', netChange: '+50', label: 'Today' }]
      };

      window.updateOverlay(mockData);

      const container = document.getElementById('overlay-yamamoto-v');
      expect(container.classList.contains('hidden')).toBe(false);
      expect(container.querySelector('.o-rank-badge').textContent).toContain('#10 Unreal');
      expect(container.querySelector('.o-elo-main').textContent).toContain('1350 ELO');
      expect(container.querySelector('.o-elo-daily').textContent).toContain('+50');
      expect(container.querySelector('.rain-canvas')).not.toBeNull();
      expect(container.classList.contains('is-elite-500')).toBe(false);
      expect(container.querySelector('.rank-elite-500')).toBeNull();
    });
  });

  describe('Gokudera Layouts', () => {
    test('gokudera-h renders structure and spawns storm emitters', () => {
      window.NavigationService.getSearch.mockReturnValue('?id=test-epic-id&token=test-jwt&layout=gokudera-h');
      jest.resetModules();
      require('../../public/js/utils');
      require('../../public/js/overlay');

      const mockData = {
        username: 'Nikov',
        headerElo: 1350,
        headerRank: '#10 Unreal',
        days: [{ currentElo: 1300, rank: '#15 Unreal', netChange: '+50', label: 'Today' }]
      };

      window.updateOverlay(mockData);

      const container = document.getElementById('overlay-gokudera-h');
      expect(container.classList.contains('hidden')).toBe(false);
      expect(container.querySelector('.o-rank-badge').textContent).toContain('#10 Unreal');
      expect(container.querySelector('.o-elo-main').textContent).toContain('1350 ELO');
      expect(container.querySelector('.o-elo-daily').textContent).toContain('+50');
      expect(container.querySelector('.storm-canvas')).not.toBeNull();
    });

    test('gokudera-v renders structure and spawns storm emitters vertically', () => {
      window.NavigationService.getSearch.mockReturnValue('?id=test-epic-id&token=test-jwt&layout=gokudera-v');
      jest.resetModules();
      require('../../public/js/utils');
      require('../../public/js/overlay');

      const mockData = {
        username: 'Nikov',
        headerElo: 1350,
        headerRank: '#10 Unreal',
        days: [{ currentElo: 1300, rank: '#15 Unreal', netChange: '+50', label: 'Today' }]
      };

      window.updateOverlay(mockData);

      const container = document.getElementById('overlay-gokudera-v');
      expect(container.classList.contains('hidden')).toBe(false);
      expect(container.querySelector('.o-rank-badge').textContent).toContain('#10 Unreal');
      expect(container.querySelector('.o-elo-main').textContent).toContain('1350 ELO');
      expect(container.querySelector('.o-elo-daily').textContent).toContain('+50');
      expect(container.querySelector('.storm-canvas')).not.toBeNull();
    });
  });

  describe('Tsuna Layouts', () => {
    test('tsuna-h renders structure with aurora canvas, flame badge, and daily gain', () => {
      window.NavigationService.getSearch.mockReturnValue('?id=test-epic-id&token=test-jwt&layout=tsuna-h');
      jest.resetModules();
      require('../../public/js/utils');
      require('../../public/js/overlay');

      const mockData = {
        username: 'Tsuna',
        headerElo: 1350,
        headerRank: '#10 Unreal',
        days: [{ currentElo: 1300, rank: '#15 Unreal', netChange: '+50', label: 'Today' }]
      };

      window.updateOverlay(mockData);

      const container = document.getElementById('overlay-tsuna-h');
      expect(container.classList.contains('hidden')).toBe(false);
      expect(container.querySelector('.o-rank-badge').textContent).toContain('#10 Unreal');
      expect(container.querySelector('.o-elo-main').textContent).toContain('1350 ELO');
      expect(container.querySelector('.o-elo-daily').textContent).toContain('+50');
      expect(container.querySelector('.aurora-canvas')).not.toBeNull();
      expect(container.querySelector('.o-rank-flame-canvas')).not.toBeNull();

      jest.advanceTimersByTime(100);
      window.dispatchEvent(new Event('resize'));
    });

    test('tsuna-h handles Unreal rank #1 with crown icon', () => {
      window.NavigationService.getSearch.mockReturnValue('?id=test-epic-id&token=test-jwt&layout=tsuna-h');
      jest.resetModules();
      require('../../public/js/utils');
      require('../../public/js/overlay');

      const mockData = {
        username: 'Tsuna',
        headerElo: 5000,
        headerRank: '#1 Unreal',
        days: [{ currentElo: 5000, rank: '#1 Unreal', netChange: '+100', label: 'Today' }]
      };

      window.updateOverlay(mockData);

      const container = document.getElementById('overlay-tsuna-h');
      expect(container.classList.contains('is-number-one')).toBe(true);
      expect(container.querySelector('.o-rank-icon')).not.toBeNull();
    });

    test('tsuna-h handles non-Unreal rank without flame canvas', () => {
      window.NavigationService.getSearch.mockReturnValue('?id=test-epic-id&token=test-jwt&layout=tsuna-h');
      jest.resetModules();
      require('../../public/js/utils');
      require('../../public/js/overlay');

      const mockData = {
        username: 'Tsuna',
        headerElo: 850,
        headerRank: 'Diamond #20',
        days: [{ currentElo: 850, rank: 'Diamond #20', netChange: '+10', label: 'Today' }]
      };

      window.updateOverlay(mockData);

      const container = document.getElementById('overlay-tsuna-h');
      expect(container.querySelector('.o-rank-flame-canvas')).toBeNull();
    });

    test('tsuna-h suppresses daily gain when player has no tracked ELO (0 ELO)', () => {
      window.NavigationService.getSearch.mockReturnValue('?id=test-epic-id&token=test-jwt&layout=tsuna-h');
      jest.resetModules();
      require('../../public/js/utils');
      require('../../public/js/overlay');

      const mockData = {
        username: 'Tsuna',
        headerElo: 0,
        headerRank: '#10 Unreal',
        days: [{ currentElo: 0, rank: '#10 Unreal', netChange: '0', label: 'Today' }]
      };

      window.updateOverlay(mockData);

      const container = document.getElementById('overlay-tsuna-h');
      expect(container.querySelector('.o-elo-daily')).toBeNull();
    });

    test('tsuna-v renders structure vertically with aurora canvas and flame badge', () => {
      window.NavigationService.getSearch.mockReturnValue('?id=test-epic-id&token=test-jwt&layout=tsuna-v');
      jest.resetModules();
      require('../../public/js/utils');
      require('../../public/js/overlay');

      const mockData = {
        username: 'Tsuna',
        headerElo: 2400,
        headerRank: '#5 Unreal',
        days: [{ currentElo: 2350, rank: '#8 Unreal', netChange: '+50', label: 'Today' }]
      };

      window.updateOverlay(mockData);

      const container = document.getElementById('overlay-tsuna-v');
      expect(container.classList.contains('hidden')).toBe(false);
      expect(container.querySelector('.o-divider-h')).not.toBeNull();
      expect(container.querySelector('.aurora-canvas')).not.toBeNull();
      expect(container.querySelector('.o-rank-flame-canvas')).not.toBeNull();

      jest.advanceTimersByTime(100);
      window.dispatchEvent(new Event('resize'));
    });

    test('tsuna-v handles Unreal rank #1 vertically with crown icon', () => {
      window.NavigationService.getSearch.mockReturnValue('?id=test-epic-id&token=test-jwt&layout=tsuna-v');
      jest.resetModules();
      require('../../public/js/utils');
      require('../../public/js/overlay');

      const mockData = {
        username: 'Tsuna',
        headerElo: 5000,
        headerRank: '#1 Unreal',
        days: [{ currentElo: 5000, rank: '#1 Unreal', netChange: '+100', label: 'Today' }]
      };

      window.updateOverlay(mockData);

      const container = document.getElementById('overlay-tsuna-v');
      expect(container.classList.contains('is-number-one')).toBe(true);
      expect(container.querySelector('.o-rank-icon')).not.toBeNull();
    });

    test('cleans up aurora and rank flame loops on layout change or stop', () => {
      window.NavigationService.getSearch.mockReturnValue('?id=test-epic-id&token=test-jwt&layout=tsuna-h');
      jest.resetModules();
      require('../../public/js/utils');
      require('../../public/js/overlay');

      const mockData = {
        username: 'Tsuna',
        headerElo: 1350,
        headerRank: '#10 Unreal',
        days: [{ currentElo: 1300, rank: '#15 Unreal', netChange: '+50', label: 'Today' }]
      };

      window.updateOverlay(mockData);

      window.stopAuroraCanvas();
      window.stopRankFlameCanvas();

      window.stopAuroraCanvas();
      window.stopRankFlameCanvas();
    });

    test('direct renderTsunaH and renderTsunaV calls work with various flags', () => {
      const containerH = document.createElement('div');
      containerH.className = 'tsuna-h';
      window.renderTsunaH(containerH, {
        rankDisplay: '#1 Unreal',
        rankClass: 'rank-unreal',
        lastRankHtml: '',
        currentElo: 3000,
        gainHtml: '<span>+50</span>',
        isNumberOne: true,
        isElite500: false
      });
      expect(containerH.classList.contains('is-number-one')).toBe(true);

      const containerV = document.createElement('div');
      containerV.className = 'tsuna-v';
      window.renderTsunaV(containerV, {
        rankDisplay: 'Diamond #10',
        rankClass: 'rank-diamond',
        lastRankHtml: '',
        currentElo: 1500,
        gainHtml: '<span>+10</span>',
        isNumberOne: false,
        isElite500: false
      });
      expect(containerV.classList.contains('is-number-one')).toBe(false);
    });
  });

  describe('Lambo Layouts', () => {
    test('lambo-h renders structure with lightning canvas, electric badge, and daily gain', () => {
      window.NavigationService.getSearch.mockReturnValue('?id=test-epic-id&token=test-jwt&layout=lambo-h');
      jest.resetModules();
      require('../../public/js/utils');
      require('../../public/js/overlay');

      const mockData = {
        username: 'Lambo',
        headerElo: 1400,
        headerRank: '#12 Unreal',
        days: [{ currentElo: 1350, rank: '#15 Unreal', netChange: '+50', label: 'Today' }]
      };

      window.updateOverlay(mockData);

      const container = document.getElementById('overlay-lambo-h');
      expect(container.classList.contains('hidden')).toBe(false);
      expect(container.querySelector('.o-rank-badge').textContent).toContain('#12 Unreal');
      expect(container.querySelector('.o-elo-main').textContent).toContain('1400 ELO');
      expect(container.querySelector('.o-elo-daily').textContent).toContain('+50');
      expect(container.querySelector('.lightning-canvas')).not.toBeNull();
      expect(container.querySelector('.o-rank-electric-canvas')).not.toBeNull();

      jest.advanceTimersByTime(200);
      window.dispatchEvent(new Event('resize'));
    });

    test('lambo-h handles Unreal rank #1 with green crown icon', () => {
      window.NavigationService.getSearch.mockReturnValue('?id=test-epic-id&token=test-jwt&layout=lambo-h');
      jest.resetModules();
      require('../../public/js/utils');
      require('../../public/js/overlay');

      const mockData = {
        username: 'Lambo',
        headerElo: 5000,
        headerRank: '#1 Unreal',
        days: [{ currentElo: 5000, rank: '#1 Unreal', netChange: '+100', label: 'Today' }]
      };

      window.updateOverlay(mockData);

      const container = document.getElementById('overlay-lambo-h');
      expect(container.classList.contains('is-number-one')).toBe(true);
      const crown = container.querySelector('.o-crown-svg');
      expect(crown).not.toBeNull();
      expect(crown.getAttribute('stroke')).toBe('#4ade80');
    });

    test('lambo-h handles non-Unreal rank without electric canvas', () => {
      window.NavigationService.getSearch.mockReturnValue('?id=test-epic-id&token=test-jwt&layout=lambo-h');
      jest.resetModules();
      require('../../public/js/utils');
      require('../../public/js/overlay');

      const mockData = {
        username: 'Lambo',
        headerElo: 850,
        headerRank: 'Diamond #20',
        days: [{ currentElo: 850, rank: 'Diamond #20', netChange: '+10', label: 'Today' }]
      };

      window.updateOverlay(mockData);

      const container = document.getElementById('overlay-lambo-h');
      expect(container.querySelector('.o-rank-electric-canvas')).toBeNull();
    });

    test('lambo-h suppresses daily gain when player has no tracked ELO (0 ELO)', () => {
      window.NavigationService.getSearch.mockReturnValue('?id=test-epic-id&token=test-jwt&layout=lambo-h');
      jest.resetModules();
      require('../../public/js/utils');
      require('../../public/js/overlay');

      const mockData = {
        username: 'Lambo',
        headerElo: 0,
        headerRank: '#10 Unreal',
        days: [{ currentElo: 0, rank: '#10 Unreal', netChange: '0', label: 'Today' }]
      };

      window.updateOverlay(mockData);

      const container = document.getElementById('overlay-lambo-h');
      expect(container.querySelector('.o-elo-daily')).toBeNull();
    });

    test('lambo-v renders structure vertically with lightning canvas and electric badge', () => {
      window.NavigationService.getSearch.mockReturnValue('?id=test-epic-id&token=test-jwt&layout=lambo-v');
      jest.resetModules();
      require('../../public/js/utils');
      require('../../public/js/overlay');

      const mockData = {
        username: 'Lambo',
        headerElo: 2400,
        headerRank: '#5 Unreal',
        days: [{ currentElo: 2350, rank: '#8 Unreal', netChange: '+50', label: 'Today' }]
      };

      window.updateOverlay(mockData);

      const container = document.getElementById('overlay-lambo-v');
      expect(container.classList.contains('hidden')).toBe(false);
      expect(container.querySelector('.o-divider-h')).not.toBeNull();
      expect(container.querySelector('.lightning-canvas')).not.toBeNull();
      expect(container.querySelector('.o-rank-electric-canvas')).not.toBeNull();

      jest.advanceTimersByTime(200);
      window.dispatchEvent(new Event('resize'));
    });

    test('cleans up lightning and electric canvas loops on layout change or stop', () => {
      window.NavigationService.getSearch.mockReturnValue('?id=test-epic-id&token=test-jwt&layout=lambo-h');
      jest.resetModules();
      require('../../public/js/utils');
      require('../../public/js/overlay');

      const mockData = {
        username: 'Lambo',
        headerElo: 1400,
        headerRank: '#10 Unreal',
        days: [{ currentElo: 1350, rank: '#15 Unreal', netChange: '+50', label: 'Today' }]
      };

      window.updateOverlay(mockData);

      window.stopLightningCanvas();
      window.stopRankElectricCanvas();

      window.stopLightningCanvas();
      window.stopRankElectricCanvas();
    });

    test('direct renderLamboH and renderLamboV calls work with various flags', () => {
      const containerH = document.createElement('div');
      containerH.className = 'lambo-h';
      window.renderLamboH(containerH, {
        rankDisplay: '#1 Unreal',
        rankClass: 'rank-unreal',
        lastRankHtml: '',
        currentElo: 3000,
        gainHtml: '<span>+50</span>',
        isNumberOne: true,
        isElite500: false
      });
      expect(containerH.classList.contains('is-number-one')).toBe(true);

      const containerV = document.createElement('div');
      containerV.className = 'lambo-v';
      window.renderLamboV(containerV, {
        rankDisplay: 'Diamond #10',
        rankClass: 'rank-diamond',
        lastRankHtml: '',
        currentElo: 1500,
        gainHtml: '<span>+10</span>',
        isNumberOne: false,
        isElite500: false
      });
      expect(containerV.classList.contains('is-number-one')).toBe(false);
    });

    test('visibilitychange pauses and resumes lambo canvas', () => {
      window.NavigationService.getSearch.mockReturnValue('?id=test-epic-id&token=test-jwt&layout=lambo-h');
      jest.resetModules();
      require('../../public/js/utils');
      require('../../public/js/overlay');

      const mockData = {
        username: 'Lambo',
        headerElo: 1400,
        headerRank: '#10 Unreal',
        days: [{ currentElo: 1350, rank: '#15 Unreal', netChange: '+50', label: 'Today' }]
      };

      window.updateOverlay(mockData);

      Object.defineProperty(document, 'hidden', { value: true, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));

      Object.defineProperty(document, 'hidden', { value: false, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
  });

  describe('Seasonal Christmas Layouts', () => {
    const seasonalCases = [
      { layout: 'winterfest-h', canvasClass: '.o-winterfest-canvas', dividerClass: '.o-divider', minBulbs: 4 },
      { layout: 'winterfest-v', canvasClass: '.o-winterfest-canvas', dividerClass: '.o-divider-h', minBulbs: 4 },
      { layout: 'frostbite-h', canvasClass: '.o-frostbite-canvas', dividerClass: '.o-divider', minBulbs: 0 },
      { layout: 'frostbite-v', canvasClass: '.o-frostbite-canvas', dividerClass: '.o-divider-h', minBulbs: 0 },
      { layout: 'giftbox-h', canvasClass: '.o-giftbox-canvas', dividerClass: '.o-divider', minBulbs: 0, hasBow: true, bowGradId: 'satinGoldH' },
      { layout: 'giftbox-v', canvasClass: '.o-giftbox-canvas', dividerClass: '.o-divider-h', minBulbs: 0, hasBow: true, bowGradId: 'satinGoldV' },
      { layout: 'xmas-night-h', canvasClass: '.o-xmas-night-canvas', dividerClass: '.o-divider', minBulbs: 0, hasRankSnow: true },
      { layout: 'xmas-night-v', canvasClass: '.o-xmas-night-canvas', dividerClass: '.o-divider-h', minBulbs: 0, hasRankSnow: true },
      { layout: 'silent-night-h', canvasClass: '.o-silent-night-canvas', dividerClass: '.o-divider', minBulbs: 0, hasRankSnow: true },
      { layout: 'silent-night-v', canvasClass: '.o-silent-night-canvas', dividerClass: '.o-divider-h', minBulbs: 0, hasRankSnow: true }
    ];

    test.each(seasonalCases)(
      '$layout renders seasonal DOM structure, canvas, and #1 star icon',
      ({ layout, canvasClass, dividerClass, minBulbs, hasBow, bowGradId, hasRankSnow }) => {
        window.NavigationService.getSearch.mockReturnValue(`?id=test-epic-id&token=test-jwt&layout=${layout}`);
        jest.resetModules();
        require('../../public/js/utils');
        require('../../public/js/overlay');

        const mockData = {
          username: 'SantaPlayer',
          headerElo: 18433,
          headerRank: '#1 Unreal',
          days: [{ currentElo: 18354, rank: '#2 Unreal', netChange: '+79', label: 'Today' }]
        };

        window.updateOverlay(mockData);

        const container = document.getElementById(`overlay-${layout}`);
        expect(container.classList.contains('hidden')).toBe(false);
        expect(container.classList.contains('is-number-one')).toBe(true);
        expect(container.querySelector('.o-rank-badge').textContent).toContain('#1 Unreal');
        expect(container.querySelector('.o-elo-main').textContent).toContain('18433 ELO');
        expect(container.querySelector('.o-elo-daily').textContent).toContain('+79');
        expect(container.querySelector(canvasClass)).not.toBeNull();
        expect(container.querySelector(dividerClass)).not.toBeNull();

        const starSvg = container.querySelector('.o-crown-svg');
        expect(starSvg).not.toBeNull();
        expect(starSvg.getAttribute('fill')).toBe('#f5d08a');
        expect(starSvg.querySelector('polygon')).not.toBeNull();

        if (minBulbs > 0) {
          expect(container.querySelectorAll('.o-fairy-bulb').length).toBe(minBulbs);
        }
        if (hasBow) {
          expect(container.querySelector('.gift-bow')).not.toBeNull();
          expect(container.querySelector(`#${bowGradId}`)).not.toBeNull();
        }
        if (hasRankSnow) {
          expect(container.querySelector('.o-rank-snow-canvas')).not.toBeNull();
        } else {
          expect(container.querySelector('.o-rank-snow-canvas')).toBeNull();
        }

        jest.advanceTimersByTime(120);
        window.dispatchEvent(new Event('resize'));
      }
    );

    test('xmas-night-h omits rank snow canvas for non-Unreal ranks', () => {
      window.NavigationService.getSearch.mockReturnValue('?id=test-epic-id&token=test-jwt&layout=xmas-night-h');
      jest.resetModules();
      require('../../public/js/utils');
      require('../../public/js/overlay');

      window.updateOverlay({
        username: 'DiamondElf',
        headerElo: 950,
        headerRank: 'Diamond #12',
        days: [{ currentElo: 920, rank: 'Diamond #14', netChange: '+30', label: 'Today' }]
      });

      const container = document.getElementById('overlay-xmas-night-h');
      expect(container.querySelector('.o-xmas-night-canvas')).not.toBeNull();
      expect(container.querySelector('.o-rank-snow-canvas')).toBeNull();
    });

    test('silent-night-h omits rank snow canvas for non-Unreal ranks', () => {
      window.NavigationService.getSearch.mockReturnValue('?id=test-epic-id&token=test-jwt&layout=silent-night-h');
      jest.resetModules();
      require('../../public/js/utils');
      require('../../public/js/overlay');

      window.updateOverlay({
        username: 'DesertShepherd',
        headerElo: 950,
        headerRank: 'Diamond #12',
        days: [{ currentElo: 920, rank: 'Diamond #14', netChange: '+30', label: 'Today' }]
      });

      const container = document.getElementById('overlay-silent-night-h');
      expect(container.querySelector('.o-silent-night-canvas')).not.toBeNull();
      expect(container.querySelector('.o-rank-snow-canvas')).toBeNull();
    });

    test('direct seasonal renderers and canvas start/stop bridges work cleanly', () => {
      const payload = {
        rankDisplay: '#15 Unreal',
        rankClass: 'rank-unreal',
        lastRankHtml: '<div class="o-next-rank">221 ELO TO <strong>#14</strong></div>',
        currentElo: 18433,
        gainHtml: '<div class="o-elo-daily">+79 <span>TODAY</span></div>',
        isNumberOne: false,
        isElite500: true
      };

      const pairs = [
        ['winterfest-h', 'renderWinterfestH', 'startWinterfestCanvas', 'stopWinterfestCanvas'],
        ['winterfest-v', 'renderWinterfestV', 'startWinterfestCanvas', 'stopWinterfestCanvas'],
        ['frostbite-h', 'renderFrostbiteH', 'startFrostbiteCanvas', 'stopFrostbiteCanvas'],
        ['frostbite-v', 'renderFrostbiteV', 'startFrostbiteCanvas', 'stopFrostbiteCanvas'],
        ['giftbox-h', 'renderGiftboxH', 'startGiftboxCanvas', 'stopGiftboxCanvas'],
        ['giftbox-v', 'renderGiftboxV', 'startGiftboxCanvas', 'stopGiftboxCanvas'],
        ['xmas-night-h', 'renderXmasNightH', 'startXmasNightCanvas', 'stopXmasNightCanvas'],
        ['xmas-night-v', 'renderXmasNightV', 'startXmasNightCanvas', 'stopXmasNightCanvas'],
        ['silent-night-h', 'renderSilentNightH', 'startSilentNightCanvas', 'stopSilentNightCanvas'],
        ['silent-night-v', 'renderSilentNightV', 'startSilentNightCanvas', 'stopSilentNightCanvas']
      ];

      pairs.forEach(([cls, renderFn, startFn, stopFn]) => {
        const el = document.createElement('div');
        el.className = cls;
        window[renderFn](el, payload);
        expect(el.classList.contains('is-elite-500')).toBe(true);
        window[startFn](el);
        jest.advanceTimersByTime(40);
        window[stopFn]();
      });

      const badgeEl = document.getElementById('overlay-xmas-night-h');
      badgeEl.className = 'overlay-container xmas-night-h';
      window.renderXmasNightH(badgeEl, payload);
      window.startRankSnowCanvas(badgeEl);
      jest.advanceTimersByTime(40);
      window.stopRankSnowCanvas();

      const silentBadgeEl = document.getElementById('overlay-silent-night-h');
      silentBadgeEl.className = 'overlay-container silent-night-h';
      window.renderSilentNightH(silentBadgeEl, payload);
      window.startRankSnowCanvas(silentBadgeEl);
      jest.advanceTimersByTime(40);
      window.stopRankSnowCanvas();
    });

    test.each(['winterfest-h', 'frostbite-h', 'giftbox-h', 'xmas-night-h', 'silent-night-h'])(
      'visibilitychange pauses and resumes %s canvas loops',
      layout => {
        window.NavigationService.getSearch.mockReturnValue(`?id=test-epic-id&token=test-jwt&layout=${layout}`);
        jest.resetModules();
        require('../../public/js/utils');
        require('../../public/js/overlay');

        window.updateOverlay({
          username: 'HolidayRunner',
          headerElo: 2100,
          headerRank: '#8 Unreal',
          days: [{ currentElo: 2050, rank: '#10 Unreal', netChange: '+50', label: 'Today' }]
        });

        Object.defineProperty(document, 'hidden', { value: true, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));

        Object.defineProperty(document, 'hidden', { value: false, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
      }
    );
  });

  describe('Polling Loop Orchestrator', () => {
    test('runRefreshLoop schedules next poll after a successful fetch', async () => {

      global.fetch.mockResolvedValue({
        status: 200,
        ok: true,
        json: async () => ({
          username: 'testplayer',
          days: [{ currentElo: 1100, rank: 'Silver #1', netChange: '+10', label: 'Today' }],
          overlayConfig: { forceNextPoll: 60000, minPoll: 45000, maxPoll: 75000 }
        })
      });

      jest.clearAllTimers();
      await window.runRefreshLoop('initial_overlay_load');

      expect(jest.getTimerCount()).toBeGreaterThan(0);
    });

    test('sendRemoteLog NOT called on reload when stream state is unchanged (OBS scene switch)', async () => {
      global.fetch.mockResolvedValue({
        status: 200,
        ok: true,
        json: async () => ({
          username: 'testplayer',
          days: [{ currentElo: 1100, rank: 'Silver #1', netChange: '+10', label: 'Today' }],
          overlayConfig: { forceNextPoll: 60000, minPoll: 45000, maxPoll: 75000 }
        })
      });

      jest.clearAllTimers();
      window._lastStreamState = true;
      window.EnvironmentService.isStreamlabs = jest.fn(() => false);
      window.obsstudio = { getStatus: jest.fn(cb => cb({ streaming: true })) };

      await window.runRefreshLoop('initial_overlay_load');

      expect(window.EnvironmentService.sendRemoteLog).not.toHaveBeenCalledWith(
        'INFO',
        expect.stringContaining('Stream Status Update'),
        expect.anything()
      );

      delete window.obsstudio;
    });

    test('sendRemoteLog IS called when stream state transitions from IDLE to LIVE', async () => {
      global.fetch.mockResolvedValue({
        status: 200,
        ok: true,
        json: async () => ({
          username: 'testplayer',
          days: [{ currentElo: 1100, rank: 'Silver #1', netChange: '+10', label: 'Today' }],
          overlayConfig: { forceNextPoll: 60000, minPoll: 45000, maxPoll: 75000 }
        })
      });

      jest.clearAllTimers();
      window._lastStreamState = false;
      window.EnvironmentService.isStreamlabs = jest.fn(() => false);
      window.obsstudio = { getStatus: jest.fn(cb => cb({ streaming: true })) };

      await window.runRefreshLoop('scheduled_refresh');

      expect(window.EnvironmentService.sendRemoteLog).toHaveBeenCalledWith(
        'INFO',
        'Stream Status Update: LIVE',
        expect.objectContaining({ trigger: 'scheduled_refresh' })
      );

      delete window.obsstudio;
    });
  });

  describe('Smart Visibility Guard (visibilitychange)', () => {
    beforeEach(() => {
      Object.defineProperty(document, 'visibilityState', {
        value: 'visible',
        configurable: true
      });
      jest.clearAllTimers();
    });

    test('does NOT poll after visibility restore in web browser (isStreamingEnv=false)', () => {
      window.EnvironmentService.isStreamingEnv.mockReturnValue(false);
      const fetchSpy = jest.fn();
      global.fetch = fetchSpy;

      document.dispatchEvent(new Event('visibilitychange'));

      expect(fetchSpy).not.toHaveBeenCalled();
    });

    test('does NOT poll after visibility restore in preview mode', () => {
      window.NavigationService.getSearch.mockReturnValue('?id=test-epic-id&token=test-jwt&preview=true');
      window.EnvironmentService.isStreamingEnv.mockReturnValue(true);
      const fetchSpy = jest.fn();
      global.fetch = fetchSpy;

      document.dispatchEvent(new Event('visibilitychange'));

      expect(fetchSpy).not.toHaveBeenCalled();
    });

    test('calls runRefreshLoop after visibility restore in OBS streaming environment', () => {
      window.EnvironmentService.isStreamingEnv.mockReturnValue(true);
      const consoleSpy = jest.spyOn(console, 'log').mockImplementation(() => {});

      document.dispatchEvent(new Event('visibilitychange'));

      expect(consoleSpy).toHaveBeenCalledWith(
        '[OBS Overlay] Resuming: refreshing missed sync...'
      );

      consoleSpy.mockRestore();
    });
  });

  describe('Season Reset & Stale Persistence Fail-Safe', () => {
    const todayUtc = new Date().toISOString().split('T')[0];

    test('unranked in new season purges stale localStorage even if date matches today', () => {
      const key = 'overlay_last_valid_state_twitch kyriexz';
      localStorage.setItem(key, JSON.stringify({
        elo: 3950,
        rank: '#169 Unreal',
        rankHtml: '<div class="o-next-rank">50 ELO to #168</div>',
        gain: '+0',
        date: todayUtc,
        timestamp: Date.now()
      }));

      window.updateOverlay({
        username: 'Twitch Kyriexz',
        headerRank: null,
        headerElo: null,
        promotionProgression: null,
        days: [{ currentElo: 0, rank: null, netChange: '+0', label: 'Today' }]
      });

      const container = document.getElementById('overlay-classic-h');
      const badge = container.querySelector('.o-rank-badge');
      expect(badge.textContent).toBe('Unranked');
      expect(badge.classList.contains('rank-unranked')).toBe(true);
      expect(badge.classList.contains('rank-unreal')).toBe(false);
      expect(container.classList.contains('is-elite-500')).toBe(false);
      expect(container.querySelector('.o-elo-main').textContent).toBe('0 ELO');
      expect(container.querySelector('.o-elo-daily')).toBeNull();
      expect(container.querySelector('.o-next-rank')).toBeNull();
      expect(localStorage.getItem(key)).toBeNull();
    });

    test('new season rank with promotionProgression and null ELO overrides stale localStorage ELO', () => {
      const key = 'overlay_last_valid_state_twitch kyriexz';
      localStorage.setItem(key, JSON.stringify({
        elo: 3950,
        rank: '#169 Unreal',
        date: todayUtc,
        timestamp: Date.now()
      }));

      window.updateOverlay({
        username: 'Twitch Kyriexz',
        headerRank: 'Gold II',
        headerElo: null,
        promotionProgression: 50,
        days: [{ currentElo: 0, rank: 'Gold II', netChange: '+0', label: 'Today' }]
      });

      const container = document.getElementById('overlay-classic-h');
      const badge = container.querySelector('.o-rank-badge');
      expect(badge.textContent).toBe('Gold II');
      expect(badge.classList.contains('rank-gold')).toBe(true);
      expect(container.querySelector('.o-elo-main').textContent).toBe('50%');
      expect(container.querySelector('.o-elo-daily')).toBeNull();
      expect(localStorage.getItem(key)).toBeNull();
    });

    test('multi-day stale localStorage is NOT hydrated on 0 ELO and NOT refreshed', () => {
      const key = 'overlay_last_valid_state_staleuser';
      localStorage.setItem(key, JSON.stringify({
        elo: 3950,
        rank: '#169 Unreal',
        date: '2026-12-03',
        timestamp: 1000
      }));

      window.updateOverlay({
        username: 'StaleUser',
        headerRank: '#50 Unreal',
        headerElo: null,
        promotionProgression: null,
        days: [{ currentElo: 0, rank: '#50 Unreal', netChange: '+0', label: 'Today' }]
      });

      const container = document.getElementById('overlay-classic-h');
      expect(container.querySelector('.o-elo-main').textContent).toBe('0 ELO');
      expect(JSON.parse(localStorage.getItem(key)).date).toBe('2026-12-03');
    });

    test('same-day transient glitch preserves same-day cache without refreshing timestamp', () => {
      const key = 'overlay_last_valid_state_activepro';
      localStorage.setItem(key, JSON.stringify({
        elo: 4500,
        rank: '#10 Unreal',
        rankHtml: '<div class="o-next-rank">10 ELO to #9</div>',
        gain: '+120',
        date: todayUtc,
        timestamp: 123456
      }));

      window.updateOverlay({
        username: 'ActivePro',
        headerRank: null,
        headerElo: null,
        promotionProgression: null,
        days: [{ currentElo: 0, rank: 'Unreal', netChange: '+0', label: 'Today' }]
      });

      const container = document.getElementById('overlay-classic-h');
      expect(container.querySelector('.o-rank-badge').textContent).toContain('#10 Unreal');
      expect(container.querySelector('.o-elo-main').textContent).toBe('4500 ELO');
      expect(JSON.parse(localStorage.getItem(key)).timestamp).toBe(123456);
    });

    test('non-Unreal rank with fresh ELO overwrites stale #1 Unreal in localStorage', () => {
      const key = 'overlay_last_valid_state_emiptest';
      localStorage.setItem(key, JSON.stringify({
        elo: 10017,
        rank: '#1 Unreal',
        date: todayUtc,
        timestamp: 123456
      }));

      window.updateOverlay({
        username: 'EmipTest',
        headerRank: 'Champion III',
        headerElo: 2451,
        promotionProgression: 66,
        days: [{ currentElo: 2428, rank: 'Champion III', netChange: '+48', label: 'Today' }]
      });

      const container = document.getElementById('overlay-classic-h');
      expect(container.querySelector('.o-rank-badge').textContent).toBe('Champion III');
      expect(container.querySelector('.o-elo-main').textContent).toBe('2451 ELO');
      const persisted = JSON.parse(localStorage.getItem(key));
      expect(persisted.elo).toBe(2451);
      expect(persisted.rank).toBe('Champion III');
    });
  });

  describe('nextRank recalculation with snapshotElo', () => {
    test('renders 1 ELO to targetRank when snapshotElo ties targetElo', () => {
      window.updateOverlay({
        username: 'Froztiny',
        headerRank: '#247 Unreal',
        headerElo: 3225,
        nextRank: { targetRank: '#246', targetElo: 3225, eloNeeded: 25 },
        days: [{ currentElo: 3200, rank: '#247 Unreal', netChange: '+0', label: 'Today' }]
      });

      const nextRankEl = document.getElementById('overlay-classic-h').querySelector('.o-next-rank');
      expect(nextRankEl).not.toBeNull();
      expect(nextRankEl.textContent).toContain('1');
      expect(nextRankEl.textContent).toContain('#246');
    });

    test('suppresses .o-next-rank when snapshotElo exceeds targetElo', () => {
      window.updateOverlay({
        username: 'Froztiny',
        headerRank: '#247 Unreal',
        headerElo: 3230,
        nextRank: { targetRank: '#246', targetElo: 3225, eloNeeded: 25 },
        days: [{ currentElo: 3200, rank: '#247 Unreal', netChange: '+0', label: 'Today' }]
      });

      const nextRankEl = document.getElementById('overlay-classic-h').querySelector('.o-next-rank');
      expect(nextRankEl).toBeNull();
    });

    test('recalculates adjustedEloNeeded when snapshotElo is below targetElo', () => {
      window.updateOverlay({
        username: 'Froztiny',
        headerRank: '#247 Unreal',
        headerElo: 3210,
        nextRank: { targetRank: '#246', targetElo: 3225, eloNeeded: 25 },
        days: [{ currentElo: 3200, rank: '#247 Unreal', netChange: '+0', label: 'Today' }]
      });

      const nextRankEl = document.getElementById('overlay-classic-h').querySelector('.o-next-rank');
      expect(nextRankEl).not.toBeNull();
      expect(nextRankEl.textContent).toContain('15');
      expect(nextRankEl.textContent).toContain('#246');
    });
  });

  describe('Vongola Guardians (Ryohei, Mukuro, Hibari)', () => {
    const loadWithLayout = (layout) => {
      window.NavigationService.getSearch.mockReturnValue(`?id=test-epic-id&token=test-jwt&layout=${layout}`);
      jest.resetModules();
      require('../../public/js/utils');
      require('../../public/js/overlay');
    };

    test('renders ryohei-h and ryohei-v with Sun Flame canvas and lemon-yellow #1 crown', () => {
      loadWithLayout('ryohei-h');
      window.updateOverlay({
        username: 'RyoheiH',
        headerRank: '#1 Unreal',
        headerElo: 18433,
        days: [{ currentElo: 18433, rank: '#1 Unreal', netChange: '+79', label: 'Today' }]
      });

      const hEl = document.getElementById('overlay-ryohei-h');
      expect(hEl.classList.contains('hidden')).toBe(false);
      expect(hEl.querySelector('.ryohei-canvas')).not.toBeNull();
      expect(hEl.querySelector('.o-divider')).not.toBeNull();
      expect(hEl.querySelector('.o-rank-text').getAttribute('data-text')).toBe('#1 Unreal');
      expect(hEl.querySelector('.o-rank-icon svg').getAttribute('stroke')).toBe('#facc15');
      expect(hEl.querySelector('.o-rank-icon').parentElement.classList.contains('o-rank-badge')).toBe(true);

      loadWithLayout('ryohei-v');
      window.updateOverlay({
        username: 'RyoheiV',
        headerRank: '#15 Unreal',
        headerElo: 15000,
        days: [{ currentElo: 15000, rank: '#15 Unreal', netChange: '+10', label: 'Today' }]
      });

      const vEl = document.getElementById('overlay-ryohei-v');
      expect(vEl.classList.contains('hidden')).toBe(false);
      expect(vEl.querySelector('.ryohei-canvas')).not.toBeNull();
      expect(vEl.querySelector('.o-divider-h')).not.toBeNull();
    });

    test('renders mukuro-h and mukuro-v with 7 mist segments and indigo crown + red gem', () => {
      loadWithLayout('mukuro-h');
      window.updateOverlay({
        username: 'MukuroH',
        headerRank: '#1 Unreal',
        headerElo: 18433,
        days: [{ currentElo: 18433, rank: '#1 Unreal', netChange: '+40', label: 'Today' }]
      });

      const hEl = document.getElementById('overlay-mukuro-h');
      expect(hEl.classList.contains('hidden')).toBe(false);
      expect(hEl.querySelector('.mukuro-canvas')).not.toBeNull();
      expect(hEl.querySelectorAll('.o-divider .mist-seg')).toHaveLength(7);
      const crown = hEl.querySelector('.o-rank-icon svg');
      expect(crown.getAttribute('stroke')).toBe('#818cf8');
      expect(crown.querySelector('circle[fill="#dc2626"]')).not.toBeNull();

      loadWithLayout('mukuro-v');
      window.updateOverlay({
        username: 'MukuroV',
        headerRank: '#7 Unreal',
        headerElo: 14000,
        days: [{ currentElo: 14000, rank: '#7 Unreal', netChange: '-12', label: 'Today' }]
      });

      const vEl = document.getElementById('overlay-mukuro-v');
      expect(vEl.classList.contains('hidden')).toBe(false);
      expect(vEl.querySelectorAll('.o-divider-h .mist-seg')).toHaveLength(7);
    });

    test('renders hibari-h with magenta #1 crown, aria-hidden echoes on Unreal only', () => {
      loadWithLayout('hibari-h');
      window.updateOverlay({
        username: 'HibariOne',
        headerRank: '#1 Unreal',
        headerElo: 19000,
        days: [{ currentElo: 19000, rank: '#1 Unreal', netChange: '+50', label: 'Today' }]
      });

      const el = document.getElementById('overlay-hibari-h');
      expect(el.classList.contains('hidden')).toBe(false);
      expect(el.querySelector('.o-rank-icon svg').getAttribute('stroke')).toBe('#d897e2');
      const echoes = el.querySelectorAll('.o-rank-echo[aria-hidden="true"]');
      expect(echoes).toHaveLength(2);
      expect(echoes[0].textContent).toBe('#1 Unreal');

      window.updateOverlay({
        username: 'HibariChamp',
        headerRank: 'Champion II',
        headerElo: 0,
        promotionProgression: 45,
        days: [{ currentElo: 0, rank: 'Champion II', netChange: '+0', label: 'Today' }]
      });
      expect(el.querySelectorAll('.o-rank-echo')).toHaveLength(0);
    });

    test('Smart Pause visibilitychange stops and resumes Guardian canvas animations cleanly', () => {
      const cancelSpy = jest.spyOn(window, 'cancelAnimationFrame');
      const rafSpy = jest.spyOn(window, 'requestAnimationFrame');

      try {
        loadWithLayout('mukuro-h');
        window.updateOverlay({
          username: 'MukuroPause',
          headerRank: '#5 Unreal',
          headerElo: 16000,
          days: [{ currentElo: 16000, rank: '#5 Unreal', netChange: '+20', label: 'Today' }]
        });
        const mukuroEl = document.getElementById('overlay-mukuro-h');
        mukuroEl.classList.add('illusion');

        Object.defineProperty(document, 'hidden', { value: true, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
        expect(cancelSpy).toHaveBeenCalled();
        expect(mukuroEl.classList.contains('illusion')).toBe(false);

        const rafCallsBefore = rafSpy.mock.calls.length;
        Object.defineProperty(document, 'hidden', { value: false, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
        expect(rafSpy.mock.calls.length).toBeGreaterThan(rafCallsBefore);
      } finally {
        Object.defineProperty(document, 'hidden', { value: false, configurable: true });
        cancelSpy.mockRestore();
        rafSpy.mockRestore();
      }
    });

    test('handles prefers-reduced-motion and missing getBoundingClientRect without throwing', () => {
      const originalMatchMedia = window.matchMedia;
      window.matchMedia = jest.fn(() => ({ matches: true }));
      const el = document.getElementById('overlay-ryohei-h');
      const originalRect = el.getBoundingClientRect;
      el.getBoundingClientRect = undefined;

      try {
        loadWithLayout('ryohei-h');
        expect(() => {
          window.updateOverlay({
            username: 'RyoheiSafe',
            headerRank: '#9 Unreal',
            headerElo: 15500,
            days: [{ currentElo: 15500, rank: '#9 Unreal', netChange: '+12', label: 'Today' }]
          });
          jest.advanceTimersByTime(64);
        }).not.toThrow();
      } finally {
        window.matchMedia = originalMatchMedia;
        el.getBoundingClientRect = originalRect;
      }
    });

    test('unknown layout slug still falls back safely to classic-h', () => {
      loadWithLayout('nonexistent-x');
      window.updateOverlay({
        username: 'FallbackUser',
        headerRank: '#20 Unreal',
        headerElo: 12000,
        days: [{ currentElo: 12000, rank: '#20 Unreal', netChange: '+5', label: 'Today' }]
      });
      expect(document.getElementById('overlay-classic-h').classList.contains('hidden')).toBe(false);
    });
  });
});
