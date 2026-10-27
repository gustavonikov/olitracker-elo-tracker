const playerService = require('../../services/playerService');
const scraper = require('../../services/dataResolver');
const leaderboardService = require('../../services/leaderboardService');
const statsService = require('../../services/statsService');
const playerStatsService = require('../../services/playerStatsService');

jest.mock('../../services/dataResolver');
jest.mock('../../services/leaderboardService');
jest.mock('../../services/statsService');
jest.mock('../../services/playerStatsService');

describe('PlayerService - Full Lifecycle Suite', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    playerService.__clearCache();

    statsService.isPlayerTracked.mockResolvedValue(false);
    statsService.recordError.mockReturnValue(Promise.resolve({}));
    playerStatsService.getPlayerStats.mockResolvedValue({
      totalGain: 0, activeDays: 0, history: [], peak: { value: 0, date: null }
    });
    playerStatsService.applyDayUpdate.mockReturnValue(false);
    leaderboardService.getNextRankInfo.mockResolvedValue({});
    leaderboardService.getLeadRankInfo.mockResolvedValue({});
    leaderboardService.getEloByRank.mockResolvedValue(null);
    leaderboardService.getRankByName.mockResolvedValue(null);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('getPlayerData should correctly orchestrate scraper and rank info', async () => {
    scraper.fetchPlayerData.mockResolvedValue({ username: 'RealNikov', days: [] });
    const result = await playerService.getPlayerData('RealNikov');
    expect(result.username).toBe('RealNikov');
  });

  test('headerElo is propagated from scraper result to processedData (API path)', async () => {
    scraper.fetchPlayerData.mockResolvedValue({ username: 'Nikov', days: [], headerElo: 68937 });
    const result = await playerService.getPlayerData('Nikov', 'web');
    expect(result.headerElo).toBe(68937);
  });

  test('headerElo is null when absent from scraper result (scraper fallback path)', async () => {
    scraper.fetchPlayerData.mockResolvedValue({ username: 'NikovScraper', days: [] });
    const result = await playerService.getPlayerData('NikovScraper', 'web');
    expect(result.headerElo).toBeNull();
  });

  test('concurrency lock: sharing promise for parallel requests', async () => {
    let resolveScraper;
    const scraperPromise = new Promise(resolve => { resolveScraper = resolve; });
    scraper.fetchPlayerData.mockReturnValue(scraperPromise);

    const p1 = playerService.getPlayerData('Nikov');
    const p2 = playerService.getPlayerData('Nikov');

    resolveScraper({ username: 'Nikov', days: [], _usedFallback: false });
    const [_r1, _r2] = await Promise.all([p1, p2]);

    expect(scraper.fetchPlayerData).toHaveBeenCalledTimes(1);
  });

  test('rate gate: waiting before subsequent overlay requests', async () => {
    jest.resetModules();
    jest.useFakeTimers();
    const ps = require('../../services/playerService');
    const sc = require('../../services/dataResolver');
    const ss = require('../../services/statsService');
    sc.fetchPlayerData.mockResolvedValue({ username: 'P1', days: [] });
    ss.isPlayerTracked.mockResolvedValue(false);

    await ps.getPlayerData('P1', 'overlay');

    const p2Promise = ps.getPlayerData('P2', 'overlay');

    jest.advanceTimersByTime(30000);

    await p2Promise;
    expect(sc.fetchPlayerData).toHaveBeenCalledTimes(2);
  }, 10000);

  test('persistent stats sync: applying day updates during CRON source', async () => {
    statsService.isPlayerTracked.mockResolvedValue(true);
    playerStatsService.getPlayerStats.mockResolvedValue({ history: [] });
    playerStatsService.applyDayUpdate.mockReturnValue(true);
    scraper.fetchPlayerData.mockResolvedValue({ username: 'Pro', days: [{currentElo: 3000}] });

    await playerService.getPlayerData('Pro', 'cron');

    expect(playerStatsService.applyDayUpdate).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      false
    );
    expect(playerStatsService.saveStats).toHaveBeenCalled();
  });

  test('force-cron: applyDayUpdate called with force=true (admin bypass for netIsApiCorrupted)', async () => {
    statsService.isPlayerTracked.mockResolvedValue(true);
    playerStatsService.getPlayerStats.mockResolvedValue({ history: [] });
    playerStatsService.applyDayUpdate.mockReturnValue(true);
    scraper.fetchPlayerData.mockResolvedValue({ username: 'Pro', days: [{ currentElo: 3000, netIsApiCorrupted: true }] });

    await playerService.getPlayerData('Pro', 'force-cron');

    expect(playerStatsService.applyDayUpdate).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      true
    );
    expect(playerStatsService.saveStats).toHaveBeenCalled();
  });

  test('seasonal: untracked player returns all-zero DTO', async () => {
    statsService.isPlayerTracked.mockResolvedValue(false);
    scraper.fetchPlayerData.mockResolvedValue({ username: 'Ghost', days: [{ currentElo: 1000 }] });

    const result = await playerService.getPlayerData('Ghost', 'web');

    expect(result.seasonal.isTracked).toBe(false);
    expect(result.seasonal.activeDays).toBe(0);
    expect(result.seasonal.avgGain).toBe(0);
    expect(result.seasonal.history).toEqual([]);
  });

  test('seasonal: activeDays and totalGain derived from history ignoring drifted Redis counters', async () => {
    statsService.isPlayerTracked.mockResolvedValue(true);
    playerStatsService.getPlayerStats.mockResolvedValue({
      totalGain: 5000,
      activeDays: 99,
      history: [
        { date: 'April 10', gain: 2000, matches: 15, wins: 10 },
        { date: 'April 11', gain: 1000, matches: 8,  wins: 5  },
        { date: 'April 12', gain: 0,    matches: 0             }
      ],
      peak: { value: 2000, date: 'April 10' }
    });
    scraper.fetchPlayerData.mockResolvedValue({ username: 'Nikov', days: [{ currentElo: 5000 }] });

    const result = await playerService.getPlayerData('Nikov', 'web');

    expect(result.seasonal.activeDays).toBe(2);
    expect(result.seasonal.totalGain).toBe(3000);
    expect(result.seasonal.avgGain).toBe(1500);
  });

  test('error recording: calls statsService on scraper failure', async () => {
    const error = new Error('Scrape Fail');
    error.status = 502;
    scraper.fetchPlayerData.mockRejectedValue(error);

    await expect(playerService.getPlayerData('FailUser')).rejects.toThrow('Scrape Fail');
    expect(statsService.recordError).toHaveBeenCalled();
  });

  test('lockdown: scraper path blocked — throws 503 without recording telemetry', async () => {
    const lockdownErr = new Error('Server in Emergency Lockdown.');
    lockdownErr.status = 503;
    lockdownErr.isLockdown = true;
    scraper.fetchPlayerData.mockRejectedValue(lockdownErr);

    await expect(playerService.getPlayerData('LockUser')).rejects.toMatchObject({ status: 503, isLockdown: true });
    expect(statsService.recordError).not.toHaveBeenCalled();
  });

  test('ELO fallback: uses days[1].currentElo for rank enrichment when days[0].currentElo is 0', async () => {
    scraper.fetchPlayerData.mockResolvedValue({
      username: '7VEN',
      days: [
        { currentElo: 0,     rank: '#1 Unreal', netChange: '+0',  entries: [] },
        { currentElo: 94072, rank: '#1 Unreal', netChange: '+920', entries: ['mock'] }
      ]
    });

    await playerService.getPlayerData('7VEN', 'web');

    expect(leaderboardService.getLeadRankInfo).toHaveBeenCalledWith('#1 Unreal', 94072, 'web');
    expect(leaderboardService.getNextRankInfo).toHaveBeenCalledWith('#1 Unreal', 94072, 'web');
  });

  describe('ELO Day Bridge orchestration', () => {
    function dayBeforeYesterdayLabel() {
      const d = new Date();
      d.setUTCDate(d.getUTCDate() - 2);
      return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });
    }

    let ps, sc, pss, ss, lb;
    beforeEach(() => {
      jest.resetModules();
      ps = require('../../services/playerService');
      sc = require('../../services/dataResolver');
      pss = require('../../services/playerStatsService');
      ss = require('../../services/statsService');
      lb = require('../../services/leaderboardService');

      ss.isPlayerTracked.mockResolvedValue(false);
      ss.recordError.mockReturnValue(Promise.resolve({}));
      pss.getPlayerStats.mockResolvedValue({ totalGain: 0, activeDays: 0, history: [], peak: { value: 0, date: null } });
      pss.applyDayUpdate.mockReturnValue(false);
      lb.getNextRankInfo.mockResolvedValue({});
      lb.getLeadRankInfo.mockResolvedValue({});
      lb.getRankByName.mockResolvedValue(null);
    });

    test('non-overlay: getPlayerStats is called to pre-fetch bridge', async () => {
      sc.fetchPlayerData.mockResolvedValue({ username: 'Niko', days: [] });

      await ps.getPlayerData('Niko', 'web');

      expect(pss.getPlayerStats).toHaveBeenCalledWith('Niko');
    });

    test('overlay: getPlayerStats is NOT called (bridge skipped)', async () => {
      sc.fetchPlayerData.mockResolvedValue({ username: 'Niko', days: [] });

      await ps.getPlayerData('Niko', 'overlay');

      expect(pss.getPlayerStats).not.toHaveBeenCalled();
    });

    test('bridge: fetchPlayerData receives bridgeElo from history endElo', async () => {
      const bridgeLabel = dayBeforeYesterdayLabel();
      pss.getPlayerStats.mockResolvedValue({
        totalGain: 0, activeDays: 1,
        history: [{ date: bridgeLabel, gain: 2000, endElo: 71384 }]
      });
      sc.fetchPlayerData.mockResolvedValue({ username: 'Niko', days: [] });

      await ps.getPlayerData('Niko', 'web');

      expect(sc.fetchPlayerData).toHaveBeenCalledWith('Niko', 'web', { bridgeElo: 71384, mode: 'br' });
    });

    test('bridge: fetchPlayerData receives bridgeElo=null when no matching history entry', async () => {
      pss.getPlayerStats.mockResolvedValue({ totalGain: 0, activeDays: 0, history: [] });
      sc.fetchPlayerData.mockResolvedValue({ username: 'Niko', days: [] });

      await ps.getPlayerData('Niko', 'web');

      expect(sc.fetchPlayerData).toHaveBeenCalledWith('Niko', 'web', { bridgeElo: null, mode: 'br' });
    });

    test('overlay+sessionStartElo: injected as bridgeElo, getPlayerStats not called', async () => {
      sc.fetchPlayerData.mockResolvedValue({ username: 'Nikov', days: [{ currentElo: 75258 }] });

      await ps.getPlayerData('Nikov', 'overlay', 75100, false, 75000);

      expect(pss.getPlayerStats).not.toHaveBeenCalled();
      expect(sc.fetchPlayerData).toHaveBeenCalledWith(
        'Nikov', 'overlay',
        { bridgeElo: 75000, mode: 'br' }
      );
    });

    test('overlay cold-start (no sessionStartElo): bridgeElo=null, getPlayerStats not called', async () => {
      sc.fetchPlayerData.mockResolvedValue({ username: 'Nikov', days: [] });

      await ps.getPlayerData('Nikov', 'overlay', null, false, null);

      expect(pss.getPlayerStats).not.toHaveBeenCalled();
      expect(sc.fetchPlayerData).toHaveBeenCalledWith(
        'Nikov', 'overlay',
        { bridgeElo: null, mode: 'br' }
      );
    });

    test('web path: sessionStartElo arg ignored, Redis bridge used instead', async () => {
      const bridgeLabel = dayBeforeYesterdayLabel();
      pss.getPlayerStats.mockResolvedValue({
        totalGain: 0, activeDays: 1,
        history: [{ date: bridgeLabel, gain: 500, endElo: 74000 }]
      });
      sc.fetchPlayerData.mockResolvedValue({ username: 'Niko', days: [] });

      await ps.getPlayerData('Niko', 'web', null, false, 99999);

      expect(sc.fetchPlayerData).toHaveBeenCalledWith('Niko', 'web', { bridgeElo: 74000, mode: 'br' });
    });

    test('cron: preloadedStats reused for sync (getPlayerStats called exactly once)', async () => {
      ss.isPlayerTracked.mockResolvedValue(true);
      pss.applyDayUpdate.mockReturnValue(true);
      sc.fetchPlayerData.mockResolvedValue({ username: 'Pro', days: [{ currentElo: 3000 }] });

      await ps.getPlayerData('Pro', 'cron');

      expect(pss.getPlayerStats).toHaveBeenCalledTimes(1);
    });
  });

  describe('Match Detection Engine V4.3 — isSimplified layout-aware detection', () => {
    let ps, sc, ss, lb;
    beforeEach(() => {
      jest.resetModules();
      ps = require('../../services/playerService');
      sc = require('../../services/dataResolver');
      ss = require('../../services/statsService');
      lb = require('../../services/leaderboardService');
      ss.isPlayerTracked.mockResolvedValue(false);
      ss.recordError.mockReturnValue(Promise.resolve({}));
      lb.getNextRankInfo.mockResolvedValue({});
      lb.getLeadRankInfo.mockResolvedValue({});
      lb.getEloByRank.mockResolvedValue(null);
      lb.getRankByName.mockResolvedValue(null);
    });

    test('simplified=true: eloChanged when headerElo changes even if days[0].currentElo is unchanged', async () => {
      sc.fetchPlayerData.mockResolvedValue({
        username: 'Nikov', days: [{ currentElo: 5000 }], headerElo: 5100
      });
      const result = await ps.getPlayerData('Nikov', 'overlay', 5000, true);
      expect(result.eloChanged).toBe(true);
    });

    test('simplified=false: eloChanged is false when only headerElo diverges (hibari isolation)', async () => {
      sc.fetchPlayerData.mockResolvedValue({
        username: 'Nikov', days: [{ currentElo: 5000 }], headerElo: 5100
      });
      const result = await ps.getPlayerData('Nikov', 'overlay', 5000, false);
      expect(result.eloChanged).toBe(false);
    });

    test('simplified=true: cold-start cache fallback uses cachedEntry.data.headerElo (not days[0].currentElo)', async () => {
      jest.useFakeTimers();
      sc.fetchPlayerData.mockResolvedValueOnce({
        username: 'Nikov', days: [{ currentElo: 5000 }], headerElo: 5000
      });
      await ps.getPlayerData('Nikov', 'overlay', null, true);

      jest.advanceTimersByTime(35000);

      sc.fetchPlayerData.mockResolvedValueOnce({
        username: 'Nikov', days: [{ currentElo: 5000 }], headerElo: 5100
      });
      const result = await ps.getPlayerData('Nikov', 'overlay', null, true);
      expect(result.eloChanged).toBe(true);
    });

    test('simplified=true: leaderboard ELO fallback fires when headerElo is 0 and rank is present', async () => {
      lb.getEloByRank.mockResolvedValue(74500);
      sc.fetchPlayerData.mockResolvedValue({
        username: 'Nikov', days: [{ currentElo: 0 }], headerElo: 0, headerRank: '#4 Unreal'
      });

      const result = await ps.getPlayerData('Nikov', 'overlay', 73000, true);

      expect(lb.getEloByRank).toHaveBeenCalledWith('#4 Unreal');
      expect(result.headerElo).toBe(74500);
      expect(result.eloChanged).toBe(true);
    });

    test('simplified=true: leaderboard ELO fallback uses days[0].rank when both headerElo and headerRank are null (full API failure)', async () => {
      lb.getEloByRank.mockResolvedValue(74956);
      sc.fetchPlayerData.mockResolvedValue({
        username: 'Nikov',
        days: [{ currentElo: 0, rank: '#4 Unreal' }],
        headerElo: null,
        headerRank: null
      });

      const result = await ps.getPlayerData('Nikov', 'overlay', 73000, true);

      expect(lb.getEloByRank).toHaveBeenCalledWith('#4 Unreal');
      expect(result.headerElo).toBe(74956);
    });

    test('simplified=false: LB is called for enrichment but headerElo stays null (not a simplified layout)', async () => {
      lb.getEloByRank.mockResolvedValue(74500);
      sc.fetchPlayerData.mockResolvedValue({
        username: 'Nikov', days: [{ currentElo: 0, rank: '#4 Unreal' }], headerElo: 0, headerRank: '#4 Unreal'
      });

      const result = await ps.getPlayerData('Nikov', 'overlay', null, false);

      expect(lb.getEloByRank).toHaveBeenCalledWith('#4 Unreal');
      expect(result.headerElo).toBeNull();
      expect(lb.getNextRankInfo).toHaveBeenCalledWith('#4 Unreal', 74500, 'overlay');
      expect(lb.getLeadRankInfo).toHaveBeenCalledWith('#4 Unreal', 74500, 'overlay');
      expect(result.days[0].currentElo).toBe(74500);
    });

    test('simplified=false: does NOT overwrite non-zero currentElo with lbEloFallback (API priority)', async () => {
      lb.getEloByRank.mockResolvedValue(74500);
      sc.fetchPlayerData.mockResolvedValue({
        username: 'Nikov', days: [{ currentElo: 75026, rank: '#4 Unreal' }], headerElo: 75026, headerRank: '#4 Unreal'
      });

      const result = await ps.getPlayerData('Nikov', 'overlay', null, false);

      expect(result.days[0].currentElo).toBe(75026);
    });

    test('simplified=true: freezes overlay (eloChanged=false) when all real-time sources null and previousElo exists', async () => {
      lb.getEloByRank.mockResolvedValue(null);
      sc.fetchPlayerData.mockResolvedValue({
        username: 'Nikov', days: [{ currentElo: 72711 }], headerElo: 0, headerRank: '#4 Unreal'
      });

      const result = await ps.getPlayerData('Nikov', 'overlay', 74031, true);

      expect(result.eloChanged).toBe(false);
    });

    test('simplified=true: getNextRankInfo and getLeadRankInfo receive resolvedHeaderElo not stale history ELO', async () => {
      lb.getEloByRank.mockResolvedValue(74500);
      sc.fetchPlayerData.mockResolvedValue({
        username: 'Nikov', days: [{ currentElo: 72000, rank: '#4 Unreal' }], headerElo: 0, headerRank: '#4 Unreal'
      });

      await ps.getPlayerData('Nikov', 'overlay', null, true);

      expect(lb.getNextRankInfo).toHaveBeenCalledWith('#4 Unreal', 74500, 'overlay');
      expect(lb.getLeadRankInfo).toHaveBeenCalledWith('#4 Unreal', 74500, 'overlay');
    });
  });

  describe('LB Rank Normalization', () => {
    let ps, sc, ss, lb, pss;
    beforeEach(() => {
      jest.resetModules();
      ps = require('../../services/playerService');
      sc = require('../../services/dataResolver');
      ss = require('../../services/statsService');
      lb = require('../../services/leaderboardService');
      pss = require('../../services/playerStatsService');
      ss.isPlayerTracked.mockResolvedValue(false);
      ss.recordError.mockReturnValue(Promise.resolve({}));
      pss.getPlayerStats.mockResolvedValue({ totalGain: 0, activeDays: 0, history: [], peak: { value: 0, date: null } });
      pss.applyDayUpdate.mockReturnValue(false);
      lb.getNextRankInfo.mockResolvedValue({});
      lb.getLeadRankInfo.mockResolvedValue({});
      lb.getEloByRank.mockResolvedValue(null);
    });

    test('LB rank is NOT applied to days[0].rank — used only for ELO enrichment', async () => {
      lb.getRankByName.mockResolvedValue('#8 Unreal');
      lb.getEloByRank.mockResolvedValue(30652);
      sc.fetchPlayerData.mockResolvedValue({
        username: 'nazctrl',
        days: [{ currentElo: 30652, rank: '#22 Unreal' }],
        headerRank: '#22 Unreal'
      });

      const result = await ps.getPlayerData('nazctrl', 'web');

      expect(lb.getRankByName).toHaveBeenCalledWith('nazctrl');
      expect(result.days[0].rank).toBe('#22 Unreal');
      expect(result.headerRank).toBe('#22 Unreal');
    });

    test('keeps API rank unchanged when player is not in top-100 LB cache', async () => {
      lb.getRankByName.mockResolvedValue(null);
      sc.fetchPlayerData.mockResolvedValue({
        username: 'unknownplayer',
        days: [{ currentElo: 5000, rank: '#234 Unreal' }],
        headerRank: '#234 Unreal'
      });

      const result = await ps.getPlayerData('unknownplayer', 'web');

      expect(result.days[0].rank).toBe('#234 Unreal');
      expect(result.headerRank).toBe('#234 Unreal');
    });

    test('passes promotionProgression through to the processed payload (null when absent)', async () => {
      lb.getRankByName.mockResolvedValue(null);
      sc.fetchPlayerData.mockResolvedValue({
        username: 'deepunreal',
        days: [{ currentElo: 0, rank: '#4597 Unreal' }],
        headerElo: 0,
        headerRank: '#4597 Unreal',
        promotionProgression: 50
      });
      const withProgression = await ps.getPlayerData('deepunreal', 'web');
      expect(withProgression.promotionProgression).toBe(50);

      sc.fetchPlayerData.mockResolvedValue({
        username: 'scraperuser',
        days: [{ currentElo: 5000, rank: '#234 Unreal' }],
        headerRank: '#234 Unreal'
      });
      const withoutProgression = await ps.getPlayerData('scraperuser', 'web');
      expect(withoutProgression.promotionProgression).toBeNull();
    });

    test('uses LB ELO for chip enrichment — prevents eloNeeded < 0 when API ELO is fresher than LB cache', async () => {
      lb.getRankByName.mockResolvedValue('#8 Unreal');
      lb.getEloByRank.mockResolvedValue(30652);
      sc.fetchPlayerData.mockResolvedValue({
        username: 'nazctrl',
        days: [{ currentElo: 99999, rank: '#22 Unreal' }],
        headerElo: 99999,
        headerRank: '#22 Unreal'
      });

      await ps.getPlayerData('nazctrl', 'web');

      expect(lb.getEloByRank).toHaveBeenCalledWith('#8 Unreal');
      expect(lb.getNextRankInfo).toHaveBeenCalledWith('#22 Unreal', 30652, 'web');
      expect(lb.getLeadRankInfo).toHaveBeenCalledWith('#22 Unreal', 30652, 'web');
    });

    test('LB rank override on days[0].rank does NOT affect enrichment when headerRank is present', async () => {
      lb.getRankByName.mockResolvedValue('#8 Unreal');
      lb.getEloByRank.mockResolvedValue(30652);
      sc.fetchPlayerData.mockResolvedValue({
        username: 'nazctrl',
        days: [{ currentElo: 30652, rank: '#22 Unreal' }],
        headerRank: '#22 Unreal'
      });

      await ps.getPlayerData('nazctrl', 'web');

      expect(lb.getNextRankInfo).toHaveBeenCalledWith('#22 Unreal', 30652, 'web');
      expect(lb.getLeadRankInfo).toHaveBeenCalledWith('#22 Unreal', 30652, 'web');
    });

    test('rankForEnrichment falls back to days[0].rank when headerRank is null', async () => {
      lb.getRankByName.mockResolvedValue(null);
      lb.getEloByRank.mockResolvedValue(null);
      sc.fetchPlayerData.mockResolvedValue({
        username: 'nazctrl',
        days: [{ currentElo: 30000, rank: '#10 Unreal' }],
        headerRank: null
      });

      await ps.getPlayerData('nazctrl', 'web');

      expect(lb.getNextRankInfo).toHaveBeenCalledWith('#10 Unreal', 30000, 'web');
      expect(lb.getLeadRankInfo).toHaveBeenCalledWith('#10 Unreal', 30000, 'web');
    });
  });

  describe('Ranked Mode (Reload)', () => {
    let ps, sc, ss, lb, pss, lbReload;
    beforeEach(() => {
      jest.resetModules();
      ps = require('../../services/playerService');
      sc = require('../../services/dataResolver');
      ss = require('../../services/statsService');
      lb = require('../../services/leaderboardService');
      pss = require('../../services/playerStatsService');
      // Overlay Rate Gate: shrink the min gap so consecutive overlay fetches do not wait ~10s (real timers).
      require('../../config/config').SCRAPER.API_MIN_GAP = 0.001;
      ss.isPlayerTracked.mockResolvedValue(false);
      ss.recordError.mockReturnValue(Promise.resolve({}));
      pss.getPlayerStats.mockResolvedValue({ totalGain: 0, activeDays: 0, history: [], peak: { value: 0, date: null } });
      pss.applyDayUpdate.mockReturnValue(false);
      lb.getNextRankInfo.mockResolvedValue({ from: 'br' });
      lb.getLeadRankInfo.mockResolvedValue({ from: 'br' });
      lb.getEloByRank.mockResolvedValue(null);
      lb.getRankByName.mockResolvedValue(null);
      lbReload = {
        getNextRankInfo: jest.fn().mockResolvedValue({ from: 'reload' }),
        getLeadRankInfo: jest.fn().mockResolvedValue({ from: 'reload' }),
        getEloByRank: jest.fn().mockResolvedValue(null),
        getRankByName: jest.fn().mockResolvedValue(null)
      };
      lb.forMode.mockImplementation((m) => (m === 'reload' ? lbReload : lb));
    });

    test('forwards mode to the resolver (default br)', async () => {
      sc.fetchPlayerData.mockResolvedValue({ username: 'p', days: [] });

      await ps.getPlayerData('p', 'overlay');
      expect(sc.fetchPlayerData).toHaveBeenLastCalledWith('p', 'overlay', expect.objectContaining({ mode: 'br' }));

      await ps.getPlayerData('p', 'overlay', null, false, null, 'reload');
      expect(sc.fetchPlayerData).toHaveBeenLastCalledWith('p', 'overlay', expect.objectContaining({ mode: 'reload' }));
    });

    test('cache isolation: BR and Reload overlays of the same player do not cross-contaminate', async () => {
      sc.fetchPlayerData
        .mockResolvedValueOnce({ username: 'p', days: [{ currentElo: 1111, rank: 'BR' }] })
        .mockResolvedValueOnce({ username: 'p', days: [{ currentElo: 2222, rank: 'RELOAD' }] });

      const br = await ps.getPlayerData('p', 'overlay');
      const reload = await ps.getPlayerData('p', 'overlay', null, false, null, 'reload');
      const brAgain = await ps.getPlayerData('p', 'overlay');
      const reloadAgain = await ps.getPlayerData('p', 'overlay', null, false, null, 'reload');

      expect(br.days[0].currentElo).toBe(1111);
      expect(reload.days[0].currentElo).toBe(2222);
      expect(brAgain.days[0].currentElo).toBe(1111);
      expect(reloadAgain.days[0].currentElo).toBe(2222);
      expect(brAgain._cached).toBe(true);
      expect(reloadAgain._cached).toBe(true);
      expect(sc.fetchPlayerData).toHaveBeenCalledTimes(2);
    });

    test('concurrency lock is per mode: parallel BR + Reload fetches both reach the resolver', async () => {
      sc.fetchPlayerData.mockResolvedValue({ username: 'p', days: [] });

      await Promise.all([
        ps.getPlayerData('p', 'overlay'),
        ps.getPlayerData('p', 'overlay', null, false, null, 'reload')
      ]);

      expect(sc.fetchPlayerData).toHaveBeenCalledTimes(2);
    });

    test('Reload uses the Reload leaderboard for chips and never the BR one', async () => {
      lbReload.getRankByName.mockResolvedValue('#3 Unreal');
      lbReload.getEloByRank.mockResolvedValue(64747);
      sc.fetchPlayerData.mockResolvedValue({
        username: 'jake 0505',
        days: [{ currentElo: 64747, rank: '#3 Unreal' }],
        headerElo: 64747,
        headerRank: '#3 Unreal'
      });

      const result = await ps.getPlayerData('jake 0505', 'overlay', null, false, null, 'reload');

      expect(lbReload.getNextRankInfo).toHaveBeenCalledWith('#3 Unreal', 64747, 'overlay');
      expect(lbReload.getLeadRankInfo).toHaveBeenCalledWith('#3 Unreal', 64747, 'overlay');
      expect(result.nextRank).toEqual({ from: 'reload' });
      expect(lb.getNextRankInfo).not.toHaveBeenCalled();
      expect(lb.getRankByName).not.toHaveBeenCalled();
    });

    test('cold Reload profile (no header ELO/rank) falls back to the Reload LB rank and ELO', async () => {
      lbReload.getRankByName.mockResolvedValue('#7 Unreal');
      lbReload.getEloByRank.mockResolvedValue(35158);
      sc.fetchPlayerData.mockResolvedValue({
        username: 'candyman',
        days: [{ currentElo: 0, rank: null }],
        headerElo: 0,
        headerRank: null
      });

      const result = await ps.getPlayerData('candyman', 'overlay', null, true, null, 'reload');

      expect(result.headerRank).toBe('#7 Unreal');
      expect(lbReload.getNextRankInfo).toHaveBeenCalledWith('#7 Unreal', 35158, 'overlay');
      expect(lb.getEloByRank).not.toHaveBeenCalled();
    });

    test('BR keeps using the legacy leaderboard exports (regression)', async () => {
      sc.fetchPlayerData.mockResolvedValue({ username: 'p', days: [{ currentElo: 100, rank: '#9 Unreal' }], headerRank: '#9 Unreal' });

      await ps.getPlayerData('p', 'overlay');

      expect(lb.getNextRankInfo).toHaveBeenCalledWith('#9 Unreal', 100, 'overlay');
      expect(lb.forMode).not.toHaveBeenCalled();
    });

    test('rejects non-BR modes outside the overlay (no BR history pollution)', async () => {
      await expect(ps.getPlayerData('p', 'cron', null, false, null, 'reload')).rejects.toMatchObject({ status: 400 });
      await expect(ps.getPlayerData('p', 'web', null, false, null, 'reload')).rejects.toMatchObject({ status: 400 });
      expect(sc.fetchPlayerData).not.toHaveBeenCalled();
      expect(pss.getPlayerStats).not.toHaveBeenCalled();
      expect(pss.applyDayUpdate).not.toHaveBeenCalled();
    });

    test('rejects an unknown mode with 400', async () => {
      await expect(ps.getPlayerData('p', 'overlay', null, false, null, 'zero-build')).rejects.toMatchObject({ status: 400 });
      expect(sc.fetchPlayerData).not.toHaveBeenCalled();
    });

    test('clearPlayerCache drops the entries of every mode for the user', async () => {
      sc.fetchPlayerData.mockResolvedValue({ username: 'p', days: [] });
      await ps.getPlayerData('p', 'overlay');
      await ps.getPlayerData('p', 'overlay', null, false, null, 'reload');

      await ps.clearPlayerCache('P');

      await ps.getPlayerData('p', 'overlay');
      await ps.getPlayerData('p', 'overlay', null, false, null, 'reload');
      expect(sc.fetchPlayerData).toHaveBeenCalledTimes(4);
    });
  });
});
