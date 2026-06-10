/**
 * @jest-environment jsdom
 */

// Mock utilities and favorites that the renderer expects in the global browser scope
global.escapeHtml = (str) => String(str).replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
global.getFavorites = () => [];
global.StorageService = { isOwner: () => false, isAdmin: () => false };

const CardRenderer = require('../../public/js/renderers/cardRenderer');

describe('CardRenderer - Final UI Suite', () => {

  test('buildDayCard should generate HTML with rank badges, name, and icons', () => {
    const mockDay = {
      label: 'Today', netChange: '+50', totalMatches: 2,
      entries: ['+25|1|50|Victory Royale', '+25|2|40|Top Placement'],
      currentElo: 2500, rank: '#5 Elite'
    };
    const mockNext = { targetRank: '#4', targetElo: 2600, eloNeeded: 100 };

    const html = CardRenderer.buildDayCard(mockDay, {
      username: 'RealNikov',
      url: 'http://test.com',
      showName: true,
      nextRankInfo: mockNext,
      usedFallback: false
    });

    // Verify EVERYTHING: Name, Rank, Badges, and Status Icons
    expect(html).toContain('RealNikov');
    expect(html).toContain('#5 Elite');
    expect(html).toContain('<span class="rank-chip-label">Next:</span> <strong>#4</strong>');
    expect(html).toContain('🏆'); // Victory Icon (detected via split[3] === 'Victory Royale')
    expect(html).toContain('✨'); // Top Placement Icon
  });

  test('buildDayCard should show empty match notice when entries are empty', () => {
    // Scenario where the scraper returns a day with no matches (empty)
    const mockDay = { label: 'Today', netChange: '0', entries: [] };
    const html = CardRenderer.buildDayCard(mockDay, {
      username: 'Empty',
      url: 'http://test.com',
      showName: true
    });

    expect(html).toContain('No matches recorded yet.');
  });

  test('buildDayCard should correctly switch to Overlay layout (showName=false)', () => {
    const mockDay = { label: 'Overlay', netChange: '+10', entries: ['+10|0|0|Win'] };
    const html = CardRenderer.buildDayCard(mockDay, {
      username: 'Nikov',
      url: 'http://foo',
      showName: false
    });

    expect(html).not.toContain('result-player-name');
    expect(html).toContain('session-notice');
  });

  test('buildDayCard renders player-avatar img when avatar URL is provided (API path)', () => {
    const mockDay = { label: 'Today', netChange: '+30', entries: ['+30|2|50|Victory (Solos)'] };
    const avatarUrl = 'https://olitracker.com/cdn/avatars/abc123.png';

    const html = CardRenderer.buildDayCard(mockDay, {
      username: 'Nikov',
      url: 'http://test.com',
      showName: true,
      avatar: avatarUrl
    });

    expect(html).toContain('class="player-avatar"');
    expect(html).toContain(`src="${avatarUrl}"`);
    expect(html).toContain('alt="Nikov avatar"');
  });

  test('buildDayCard does NOT render player-avatar img when avatar is null (scraper fallback)', () => {
    const mockDay = { label: 'Today', netChange: '+30', entries: ['+30|2|50|Victory (Solos)'] };

    const html = CardRenderer.buildDayCard(mockDay, {
      username: 'Nikov',
      url: 'http://test.com',
      showName: true,
      avatar: null
    });

    expect(html).not.toContain('class="player-avatar"');
    expect(html).not.toContain('<img');
  });

  test('buildDayCard should generate cycling HTML for grouped matches', () => {
    const mockDay = { label: 'Today', netChange: '+100', totalMatches: 5, entries: ['×5:100|0|0|grouped'] };
    const html = CardRenderer.buildDayCard(mockDay, {
      username: 'RealNikov',
      url: 'http://test.com',
      showName: true
    });

    expect(html).toContain('chip-grouped');
    expect(html).toContain('cycler-elo');
    expect(html).toContain('×5');
  });

  test('buildDayCard shows grouping info-icon whenever matchCount differs from entries.length', () => {
    const mockDay = { label: 'Today', netChange: '+100', totalMatches: 5, entries: ['×5:100|0|0|grouped'] };
    const GROUPING_TOOLTIP = 'difference between records and matches';

    // Both API path (usedFallback=false) and scraper path (usedFallback=true) show the icon
    const apiHtml = CardRenderer.buildDayCard(mockDay, {
      username: 'Nikov', url: 'http://foo', showName: true, usedFallback: false
    });
    expect(apiHtml).toContain(GROUPING_TOOLTIP);

    const scraperHtml = CardRenderer.buildDayCard(mockDay, {
      username: 'Nikov', url: 'http://foo', showName: true, usedFallback: true
    });
    expect(scraperHtml).toContain(GROUPING_TOOLTIP);

    // No discrepancy → no icon
    const noGroupDay = { label: 'Today', netChange: '+100', totalMatches: 1, entries: ['+100|0|0|duo'] };
    const noGroupHtml = CardRenderer.buildDayCard(noGroupDay, {
      username: 'Nikov', url: 'http://foo', showName: true, usedFallback: false
    });
    expect(noGroupHtml).not.toContain(GROUPING_TOOLTIP);
  });

  test('buildDayCard should correctly calculate CSS classes for ELO change', () => {
    const mockDay = { label: 'Today', netChange: '-10', entries: ['-10|0|10|Loss'] };
    const html = CardRenderer.buildDayCard(mockDay, {
      username: 'Loser',
      url: 'http://test.com',
      showName: false
    });

    expect(html).toContain('elo-change negative');
    expect(html).toContain('😞'); // Loss Icon
  });

  // -----------------------------------------------------------------------
  // API-path match type strings (resolveMatchType output)
  // These are the new composite formats produced by apiAdapter and consumed
  // by _getMatchStatusMeta. Each branch must be exercised explicitly.
  // -----------------------------------------------------------------------
  describe('_getMatchStatusMeta — API-path type strings', () => {
    const mkDay = (type) => ({
      label: 'Today', netChange: '+50', totalMatches: 1,
      entries: [`+50|5|100|${type}`],
      currentElo: 2500
    });
    const opts = { username: 'P', url: 'http://x', showName: false };

    test('"2 Wins (Solos)" → 🏆 icon (t.includes(win) branch)', () => {
      const html = CardRenderer.buildDayCard(mkDay('2 Wins (Solos)'), opts);
      expect(html).toContain('🏆');
    });

    test('"1 Win · 1 Top 10 (Duos)" → 🏆 icon (composite win branch)', () => {
      const html = CardRenderer.buildDayCard(mkDay('1 Win · 1 Top 10 (Duos)'), opts);
      expect(html).toContain('🏆');
    });

    test('"Top 10 (Solos)" → ✨ icon (top branch)', () => {
      const html = CardRenderer.buildDayCard(mkDay('Top 10 (Solos)'), opts);
      expect(html).toContain('✨');
    });

    test('"Top 25 (Solos)" → ✨ icon (top branch)', () => {
      const html = CardRenderer.buildDayCard(mkDay('Top 25 (Solos)'), opts);
      expect(html).toContain('✨');
    });

    test('"Defeat (Solos)" → 😞 icon (defeat branch)', () => {
      const html = CardRenderer.buildDayCard(mkDay('Defeat (Solos)'), opts);
      expect(html).toContain('😞');
    });

    test('"Victory (Duos)" → 🏆 icon (victory branch)', () => {
      const html = CardRenderer.buildDayCard(mkDay('Victory (Duos)'), opts);
      expect(html).toContain('🏆');
    });
  });

  // -----------------------------------------------------------------------
  // Skeleton rank-chip logic (expectsNextRank / expectsLeadRank)
  // Mirrors the backend leaderboardService rules:
  //   - nextRank exists only if rankNum > 1
  //   - leadRank exists only if rankNum < 500
  // -----------------------------------------------------------------------
  describe('Rank skeleton chip rendering', () => {
    const mkDayRank = (rank) => ({
      label: 'Today', netChange: '+100', entries: [], rank
    });
    const showCtx = { username: 'P', url: 'http://x', showName: true };

    test('#1 Unreal: no next-skeleton, lead-skeleton present', () => {
      const html = CardRenderer.buildDayCard(mkDayRank('#1 Unreal'), showCtx);
      expect(html).not.toContain('next-rank-chip skeleton');
      expect(html).toContain('lead-rank-chip skeleton');
    });

    test('#99 Unreal: next-skeleton present, lead-skeleton present', () => {
      const html = CardRenderer.buildDayCard(mkDayRank('#99 Unreal'), showCtx);
      expect(html).toContain('next-rank-chip skeleton');
      expect(html).toContain('lead-rank-chip skeleton');
    });

    test('#100 Unreal: next-skeleton present, lead-skeleton present (top-500 boundary)', () => {
      const html = CardRenderer.buildDayCard(mkDayRank('#100 Unreal'), showCtx);
      expect(html).toContain('next-rank-chip skeleton');
      expect(html).toContain('lead-rank-chip skeleton');
    });

    test('#499 Unreal: next-skeleton present, lead-skeleton present (last active rank)', () => {
      const html = CardRenderer.buildDayCard(mkDayRank('#499 Unreal'), showCtx);
      expect(html).toContain('next-rank-chip skeleton');
      expect(html).toContain('lead-rank-chip skeleton');
    });

    test('#500 Unreal: next-skeleton present, no lead-skeleton (at boundary >=500)', () => {
      const html = CardRenderer.buildDayCard(mkDayRank('#500 Unreal'), showCtx);
      expect(html).toContain('next-rank-chip skeleton');
      expect(html).not.toContain('lead-rank-chip skeleton');
    });

    test('non-numeric rank ("Elite"): no skeleton chips rendered', () => {
      const html = CardRenderer.buildDayCard(mkDayRank('Elite'), showCtx);
      expect(html).not.toContain('next-rank-chip skeleton');
      expect(html).not.toContain('lead-rank-chip skeleton');
    });
  });
});
