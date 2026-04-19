/**
 * scraperTransformer.test.js - Validating ELO math and progression logic.
 */

const { transformPlayerData } = require('../../services/dataResolver/scraperTransformer');

describe('ScraperTransformer — Math & Progression Engine', () => {
  const mockDayBuckets = [
    {
      label: 'Today',
      rank: 'Elite',
      winRate: '50%',
      wins: 1,
      entries: [
        { elo: 1200, kills: 10, outlived: 90, type: 'Solo', hasManualDelta: false }, // Newest
        { elo: 1150, kills: 5, outlived: 95, type: 'Solo', hasManualDelta: false }
      ]
    },
    {
      label: 'Yesterday',
      rank: 'Elite',
      winRate: '100%',
      wins: 1,
      entries: [
        {
          elo: 1100,
          kills: 2,
          outlived: 99,
          type: 'Duos',
          hasManualDelta: true,
          raw: '×3',
          groupedCount: 3,
          manualDelta: 30 // Custom grouped delta
        },
        { elo: 1000, kills: 0, outlived: 0, type: 'Solo', hasManualDelta: false } // Absolute Oldest
      ]
    }
  ];

  test('calculates ELO deltas correctly across buckets', () => {
    const res = transformPlayerData({
      canonicalUsername: 'Player',
      dayBuckets: mockDayBuckets,
      url: 'http://test.com'
    });

    // Check Today's newest match
    const today = res.days[0];
    // Next elo was 1150. 1200 - 1150 = +50
    expect(today.entries[0]).toBe('+50|10|90|Solo');

    // Check Today's second match
    // Next elo was 1100 (from yesterday's bucket). 1150 - 1100 = +50
    expect(today.entries[1]).toBe('+50|5|95|Solo');

    // Check Yesterday's grouped match
    const yesterday = res.days[1];
    // hasManualDelta was true, manualDelta was 30
    expect(yesterday.entries[0]).toBe('×3:+30|2|99|Duos');

    // Check Absolute Oldest
    // Last entry should have delta 0
    expect(yesterday.entries[1]).toBe('|0|0|Solo');
  });

  test('computes netChange and estimated flags correctly', () => {
    // Modify mock to make oldest grouped for estimation test
    const mockGroupedOldest = JSON.parse(JSON.stringify(mockDayBuckets));
    mockGroupedOldest[1].entries[1].hasManualDelta = true;
    mockGroupedOldest[1].entries[1].isGrouped = true;
    mockGroupedOldest[1].entries[1].raw = '×2';

    const res = transformPlayerData({
      canonicalUsername: 'Player',
      dayBuckets: mockGroupedOldest,
      url: 'url'
    });

    expect(res.days[1].netIsEstimated).toBe(true);
    // NetChange yesterday: 30 (from index 0) + 0 (from index 1 oldest) = +30
    expect(res.days[1].netChange).toBe('+30');
  });

  test('builds accurate progression for charts (Oldest to Newest)', () => {
    const res = transformPlayerData({
      canonicalUsername: 'Player',
      dayBuckets: mockDayBuckets,
      url: 'url'
    });

    const prog = res.progression;
    expect(prog).toHaveLength(4);

    expect(prog[0].elo).toBe(1000); // Absolute oldest
    expect(prog[0].matchCount).toBe(1);

    expect(prog[1].elo).toBe(1100); // Grouped
    expect(prog[1].matchCount).toBe(4); // 1 + 3

    expect(prog[3].elo).toBe(1200); // Newest
    expect(prog[3].matchCount).toBe(6); // 4 + 1 + 1
  });

  test('handles zero matches with safe fallback', () => {
    const res = transformPlayerData({
      canonicalUsername: 'Empty',
      dayBuckets: [],
      headerRank: 'Elite',
      headerElo: 1200,
      url: 'url'
    });

    expect(res.days).toHaveLength(1);
    expect(res.days[0].label).toBe('Live Session');
    expect(res.message).toContain('No recent matches');
  });

  test('correctly calculates avgKills and totalMatches for mixed buckets', () => {
    const res = transformPlayerData({
      canonicalUsername: 'X',
      dayBuckets: mockDayBuckets,
      url: 'url'
    });

    const yesterday = res.days[1];
    // Yesterday: matches = 3 (grouped) + 1 (oldest) = 4
    // Yesterday: kills = 2 (grouped) + 0 = 2
    // Avg kills = 2 / 4 = 0.50
    expect(yesterday.totalMatches).toBe(4);
    expect(yesterday.avgKills).toBe('0.50');
  });

  test('ELO calculation fallback: handles grouped matches without manualDelta (API path)', () => {
    const apiStyleMock = [
      {
        label: 'Today',
        entries: [
          { elo: 32009, hasManualDelta: true, raw: '×4', groupedCount: 4 }, // Newest
          { elo: 31959, hasManualDelta: false }                             // Oldest in bucket
        ]
      }
    ];

    const res = transformPlayerData({
      canonicalUsername: 'APIPlayer',
      dayBuckets: apiStyleMock,
      url: 'url'
    });

    const today = res.days[0];
    // Delta should be 32009 - 31959 = +50
    // Format should preserve raw prefix: '×4:+50'
    expect(today.entries[0]).toContain('×4:+50');
    expect(today.netChange).toBe('+50');
  });

  describe('apiNetChange — NET ELO always derived from per-match math', () => {
    test('ignores apiNetChange — uses per-match sum as single source of truth', () => {
      // See docs/oli-api-contracts.md: Oli API bug — `change` drops the first match delta.
      // apiNetChange (999) intentionally diverges from math result (477) so the test only
      // passes if the code ignores apiNetChange and uses per-match math exclusively.
      const bucketWithApiNet = [{
        label: 'Today',
        apiNetChange: 999, // divergent — would yield '+999' if override were still active
        entries: [
          { elo: 34526, hasManualDelta: false },
          { elo: 34049, hasManualDelta: false } // 34526 - 34049 = +477
        ]
      }];

      const res = transformPlayerData({
        canonicalUsername: 'ApiPlayer',
        dayBuckets: bucketWithApiNet,
        url: 'url'
      });

      // Must be +477 (math), NOT +999 (apiNetChange) — proves override is ignored
      expect(res.days[0].netChange).toBe('+477');
      expect(res.days[0].netIsEstimated).toBe(false);
    });

    test('falls back to per-match sum when apiNetChange is absent (scraper path)', () => {
      const scraperBucket = [{
        label: 'Today',
        entries: [
          { elo: 1200, hasManualDelta: false },
          { elo: 1150, hasManualDelta: false }
        ]
      }];

      const res = transformPlayerData({
        canonicalUsername: 'ScraperPlayer',
        dayBuckets: scraperBucket,
        url: 'url'
      });

      // 1200 - 1150 = +50. Oldest entry change = 0. Net = 50.
      expect(res.days[0].netChange).toBe('+50');
    });

    test('falls back to per-match sum when apiNetChange is null and sets netIsApiCorrupted', () => {
      const nullApiNetBucket = [{
        label: 'Today',
        apiNetChange: null,
        entries: [
          { elo: 1100, hasManualDelta: false },
          { elo: 1050, hasManualDelta: false }
        ]
      }];

      const res = transformPlayerData({
        canonicalUsername: 'NullApiPlayer',
        dayBuckets: nullApiNetBucket,
        url: 'url'
      });

      // Math fallback still runs for display purposes
      expect(res.days[0].netChange).toBe('+50');
      // But the corruption flag must be set so applyDayUpdate skips writing to history
      expect(res.days[0].netIsApiCorrupted).toBe(true);
    });
  });
});
