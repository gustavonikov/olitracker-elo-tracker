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

  test('forwards promotionProgression on the zero-matches fallback path', () => {
    const res = transformPlayerData({
      canonicalUsername: 'Empty',
      dayBuckets: [],
      headerRank: '#4597 Unreal',
      headerElo: 0,
      promotionProgression: 50,
      url: 'url'
    });

    expect(res.promotionProgression).toBe(50);
  });

  test('forwards promotionProgression on the main path and defaults to null (scraper)', () => {
    const buckets = [{
      label: 'Today', rank: 'Elite', winRate: '0%', wins: 0,
      entries: [{ elo: 1200, kills: 1, outlived: 10, type: 'Solo', hasManualDelta: false }]
    }];

    const withValue = transformPlayerData({ canonicalUsername: 'P', dayBuckets: buckets, headerRank: 'Elite', headerElo: 0, promotionProgression: 50, url: 'url' });
    const scraperLike = transformPlayerData({ canonicalUsername: 'P', dayBuckets: buckets, headerRank: 'Elite', headerElo: 1200, url: 'url' });

    expect(withValue.promotionProgression).toBe(50);
    expect(scraperLike.promotionProgression).toBeNull();
  });

  describe('empty-bucket days — player did not play', () => {
    // A bucket with entries: [] represents a day the API returned but the player had no ranked matches.
    const bucketWithNoPlay = [
      {
        label: 'Today',
        rank: 'Elite',
        winRate: '50%',
        wins: 1,
        entries: [
          { elo: 1200, kills: 5, outlived: 90, type: 'Solo', hasManualDelta: false }
        ]
      },
      {
        label: 'April 21',
        rank: 'Elite',
        winRate: '0%',
        wins: 0,
        entries: [] // No ranked matches this day
      }
    ];

    test('empty bucket is NOT dropped — day appears in result', () => {
      const res = transformPlayerData({
        canonicalUsername: 'Player',
        dayBuckets: bucketWithNoPlay,
        url: 'url'
      });

      // Without the fix this would be 1 (empty bucket was null-filtered).
      // With the fix, the +0 card must be present.
      expect(res.days).toHaveLength(2);
      const emptyDay = res.days.find(d => d.label === 'April 21');
      expect(emptyDay).toBeDefined();
    });

    test('empty bucket emits correct +0 card fields', () => {
      const res = transformPlayerData({
        canonicalUsername: 'Player',
        dayBuckets: bucketWithNoPlay,
        url: 'url'
      });

      const emptyDay = res.days.find(d => d.label === 'April 21');
      expect(emptyDay.netChange).toBe('+0');
      expect(emptyDay.totalMatches).toBe(0);
      expect(emptyDay.wins).toBe(0);
      expect(emptyDay.winRate).toBe('0%');
      expect(emptyDay.entries).toHaveLength(0);
      expect(emptyDay.netIsEstimated).toBe(false);
      expect(emptyDay.netIsApiCorrupted).toBe(false);
      expect(emptyDay.currentElo).toBeNull();
      expect(emptyDay.avgKills).toBe('0.00');
    });

    test('empty bucket with headerElo propagates it as currentElo (not null)', () => {
      const bucketWithHeaderElo = [
        {
          label: 'Today',
          rank: 'Elite',
          winRate: '50%',
          wins: 1,
          entries: [{ elo: 1200, kills: 5, outlived: 90, type: 'Solo', hasManualDelta: false }]
        },
        {
          label: 'April 21',
          rank: 'Elite',
          winRate: '0%',
          wins: 0,
          entries: [],
          headerElo: 94072
        }
      ];

      const res = transformPlayerData({
        canonicalUsername: 'Player',
        dayBuckets: bucketWithHeaderElo,
        url: 'url'
      });

      const emptyDay = res.days.find(d => d.label === 'April 21');
      expect(emptyDay.currentElo).toBe(94072);
    });
  });

  test('propagates avatar URL when provided (API path)', () => {
    const avatarUrl = 'https://olitracker.com/cdn/avatars/xyz.png';
    const res = transformPlayerData({
      canonicalUsername: 'Player',
      avatar: avatarUrl,
      dayBuckets: mockDayBuckets,
      url: 'url'
    });
    expect(res.avatar).toBe(avatarUrl);
  });

  test('propagates avatar as null when omitted (scraper fallback path)', () => {
    const res = transformPlayerData({
      canonicalUsername: 'Player',
      dayBuckets: mockDayBuckets,
      url: 'url'
    });
    expect(res.avatar).toBeNull();
  });

  test('propagates headerElo at result level (API path — ranked_stats.elo snapshot)', () => {
    const res = transformPlayerData({
      canonicalUsername: 'Player',
      headerElo: 68795,
      dayBuckets: mockDayBuckets,
      url: 'url'
    });
    expect(res.headerElo).toBe(68795);
  });

  test('headerElo is null when omitted (scraper fallback path has no ranked_stats)', () => {
    const res = transformPlayerData({
      canonicalUsername: 'Player',
      dayBuckets: mockDayBuckets,
      url: 'url'
    });
    expect(res.headerElo).toBeNull();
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

      expect(res.days[0].netChange).toBe('+50');
      expect(res.days[0].netIsApiCorrupted).toBe(true);
    });

    test('apiNetStart and apiNetEnd are propagated from bucket when present (DTO Field Gate — non-null)', () => {
      const bucketWithEloSnapshot = [{
        label: 'Today',
        apiNetChange: null,
        apiNetStart: 3000,
        apiNetEnd: 5000,
        entries: [
          { elo: 1100, hasManualDelta: false },
          { elo: 1050, hasManualDelta: false }
        ]
      }];

      const res = transformPlayerData({
        canonicalUsername: 'ForcePlayer',
        dayBuckets: bucketWithEloSnapshot,
        url: 'url'
      });

      expect(res.days[0].apiNetStart).toBe(3000);
      expect(res.days[0].apiNetEnd).toBe(5000);
    });

    test('apiNetStart and apiNetEnd are null when absent from bucket (DTO Field Gate — null fallback)', () => {
      const bucketWithoutSnapshot = [{
        label: 'Today',
        apiNetChange: null,
        entries: [
          { elo: 1100, hasManualDelta: false },
          { elo: 1050, hasManualDelta: false }
        ]
      }];

      const res = transformPlayerData({
        canonicalUsername: 'NullFallback',
        dayBuckets: bucketWithoutSnapshot,
        url: 'url'
      });

      expect(res.days[0].apiNetStart).toBeNull();
      expect(res.days[0].apiNetEnd).toBeNull();
    });
  });

  describe('ELO Day Bridge — bridgeElo injection', () => {
    // Two-day payload: today (newer) + yesterday (older).
    // Yesterday's oldest match (elo=71384) has no "previous" entry in the payload,
    // so without a bridge its change = 0 and netChange only sums today's matches.
    function buildTwoDayPayload() {
      return [
        {
          label: 'Today',
          entries: [
            { elo: 74460, hasManualDelta: false }, // newest
            { elo: 73000, hasManualDelta: false }
          ]
        },
        {
          label: 'Yesterday',
          entries: [
            { elo: 72500, hasManualDelta: false }, // newer
            { elo: 71384, hasManualDelta: false }  // oldest — the bridge applies here
          ]
        }
      ];
    }

    test('without bridgeElo: oldest match gets change=0 and netChange excludes its delta', () => {
      const res = transformPlayerData({
        canonicalUsername: 'Player',
        dayBuckets: buildTwoDayPayload(),
        url: 'url'
      });

      const yesterday = res.days[1];
      // Without bridge: oldest match change=0, so net = only 72500-71384 = +1116
      expect(yesterday.netChange).toBe('+1116');
      // Chip for oldest entry must NOT show a delta (isAbsoluteOldest=true, known=false)
      expect(yesterday.entries[1]).not.toMatch(/:\+|-\d/);
    });

    test('with bridgeElo: oldest match delta is correctly included in netChange', () => {
      // bridgeElo=70000 (day-before-yesterday end ELO, stored in history[0].endElo).
      // Expected delta for oldest match: 71384 - 70000 = +1384
      // Yesterday net: (72500-71384) + 1384 = 1116 + 1384 = +2500
      const res = transformPlayerData(
        { canonicalUsername: 'Player', dayBuckets: buildTwoDayPayload(), url: 'url' },
        { bridgeElo: 70000 }
      );

      const yesterday = res.days[1];
      // Divergence: +1116 without bridge vs +2500 with bridge — only passes if bridge is applied
      expect(yesterday.netChange).toBe('+2500');
    });

    test('with bridgeElo: chip for oldest match shows its delta (not a dash)', () => {
      const res = transformPlayerData(
        { canonicalUsername: 'Player', dayBuckets: buildTwoDayPayload(), url: 'url' },
        { bridgeElo: 70000 }
      );

      const yesterday = res.days[1];
      // Chip at index 1 is the oldest entry. With bridge it must show "+1384"
      expect(yesterday.entries[1]).toContain('+1384');
    });

    test('with bridgeElo: today card is unaffected (bridge only targets the absolute oldest)', () => {
      const res = transformPlayerData(
        { canonicalUsername: 'Player', dayBuckets: buildTwoDayPayload(), url: 'url' },
        { bridgeElo: 70000 }
      );

      const today = res.days[0];
      // Today net: (74460-73000) + (73000-72500) = +1460 + +500 = +1960
      // The +500 is the cross-day delta from today's oldest to yesterday's newest.
      // Bridge does NOT affect today — it only touches the absolute oldest (yesterday's last).
      expect(today.netChange).toBe('+1960');
    });

    test('with bridgeElo=null: behaves identically to no bridge (safe default)', () => {
      const withNull = transformPlayerData(
        { canonicalUsername: 'Player', dayBuckets: buildTwoDayPayload(), url: 'url' },
        { bridgeElo: null }
      );
      const withoutOption = transformPlayerData(
        { canonicalUsername: 'Player', dayBuckets: buildTwoDayPayload(), url: 'url' }
      );

      expect(withNull.days[1].netChange).toBe(withoutOption.days[1].netChange);
    });

    test('with bridgeElo + hasManualDelta: bridge delta overrides manualDelta for oldest match', () => {
      // This exercises the hasManualDelta=true branch inside computeEloDeltas (scraperTransformer.js:50).
      // Both entries use hasManualDelta=true (API path). For the absolute oldest, bridge applies:
      //   oldest.change = oldest.manualDelta ?? diff  ← diff = 71384 - 70000 = 1384
      // Since oldest has no manualDelta set, diff is used. Net yesterday = 1116 + 1384 = +2500.
      const apiPathPayload = [
        { label: 'Today', entries: [{ elo: 74460, hasManualDelta: true, raw: '×1' }, { elo: 73000, hasManualDelta: true, raw: '×1' }] },
        { label: 'Yesterday', entries: [{ elo: 72500, hasManualDelta: true, raw: '×1' }, { elo: 71384, hasManualDelta: true, raw: '×1' }] }
      ];

      const res = transformPlayerData(
        { canonicalUsername: 'Player', dayBuckets: apiPathPayload, url: 'url' },
        { bridgeElo: 70000 }
      );

      // Divergence: without bridge → +1116; with bridge + hasManualDelta → +2500
      expect(res.days[1].netChange).toBe('+2500');
    });
  });

  describe('Season Reset Guard (3000 ELO Threshold)', () => {
    test('ignores cross-season bridge drop > 3000 ELO (e.g., 42287 → 2799)', () => {
      const payload = [
        {
          label: 'Today',
          rank: 'Unreal',
          entries: [
            { elo: 2799, kills: 10, outlived: 90, type: 'Solo', hasManualDelta: false },
            { elo: 2735, kills: 5, outlived: 80, type: 'Solo', hasManualDelta: false }
          ]
        }
      ];

      // bridgeElo is 42287 (end of last season), oldest match ELO is 2735. Drop = 39552 > 3000.
      const res = transformPlayerData(
        { canonicalUsername: 'twitch emip', dayBuckets: payload, url: 'url' },
        { bridgeElo: 42287 }
      );

      const today = res.days[0];
      // Match 1: 2799 - 2735 = +64
      // Match 2 (oldest): bridge drop ignored due to 3000 ELO threshold guard (delta 0)
      // Net change must be +64 instead of -39488
      expect(today.netChange).toBe('+64');
      expect(today.entries[1]).toBe('+0|5|80|Solo');
    });

    test('ignores inter-match cross-season drop > 3000 ELO within match history', () => {
      const payload = [
        {
          label: 'Today',
          rank: 'Unreal',
          entries: [
            { elo: 2799, kills: 8, outlived: 90, type: 'Solo', hasManualDelta: false },
            { elo: 2735, kills: 4, outlived: 85, type: 'Solo', hasManualDelta: false },
            { elo: 42287, kills: 2, outlived: 50, type: 'Solo', hasManualDelta: false } // Previous season match
          ]
        }
      ];

      const res = transformPlayerData(
        { canonicalUsername: 'twitch emip', dayBuckets: payload, url: 'url' }
      );

      const today = res.days[0];
      // Match 1: 2799 - 2735 = +64
      // Match 2: 2735 - 42287 = -39552 -> Trigger Season Reset Guard (delta 0)
      // Match 3 (oldest, no bridge): delta 0
      // Net change must be +64 instead of -39488
      expect(today.netChange).toBe('+64');
    });
  });
});
