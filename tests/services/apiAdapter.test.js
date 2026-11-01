const { adaptToDayBuckets, DIVISION_MAP } = require('../../services/dataResolver/apiAdapter');

describe('ApiAdapter — Data Normalization Suite', () => {
  const now = new Date('2026-04-12T12:00:00Z');

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(now);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('Rank String Resolution', () => {
    test('maps division IDs 0 through 21 to ascending Fortnite Roman numeral tiers', () => {
      expect(DIVISION_MAP[0]).toBe('Bronze I');
      expect(DIVISION_MAP[2]).toBe('Bronze III');
      expect(DIVISION_MAP[12]).toBe('Diamond I');
      expect(DIVISION_MAP[14]).toBe('Diamond III');
      expect(DIVISION_MAP[15]).toBe('Elite I');
      expect(DIVISION_MAP[16]).toBe('Elite II');
      expect(DIVISION_MAP[17]).toBe('Elite III');
      expect(DIVISION_MAP[18]).toBe('Champion I');
      expect(DIVISION_MAP[19]).toBe('Champion II');
      expect(DIVISION_MAP[20]).toBe('Champion III');
      expect(DIVISION_MAP[21]).toBe('Unreal');

      const elitePayload = {
        ranked_stats: { 'ranked-br-combined': { division: 15, elo: 1000 } }
      };
      expect(adaptToDayBuckets(elitePayload).headerRank).toBe('Elite I');

      const championPayload = {
        ranked_stats: { 'ranked-br-combined': { division: 20, promotion_progression: 54, current_unreal_placement: null, elo: 2434 } }
      };
      expect(adaptToDayBuckets(championPayload).headerRank).toBe('Champion III');
    });

    test('handles Unreal placement ranking (#Rank Unreal) for both legacy and new divisions', () => {
      const payloadLegacy = {
        ranked_stats: { 'ranked-br-combined': { division: 17, unreal_placement: 42, elo: 5000 } }
      };
      const resultLegacy = adaptToDayBuckets(payloadLegacy);
      expect(resultLegacy.headerRank).toBe('#42 Unreal');

      const payloadNew = {
        ranked_stats: { 'ranked-br-combined': { division: 21, unreal_placement: 84, elo: 5000 } }
      };
      const resultNew = adaptToDayBuckets(payloadNew);
      expect(resultNew.headerRank).toBe('#84 Unreal');

      const payloadCurrentPlacement = {
        ranked_stats: { 'ranked-br-combined': { division: 21, current_unreal_placement: 1, elo: 120000 } }
      };
      const resultCurrentPlacement = adaptToDayBuckets(payloadCurrentPlacement);
      expect(resultCurrentPlacement.headerRank).toBe('#1 Unreal');
    });

    test('fallbacks to Unknown for invalid division', () => {
      const payload = {
        ranked_stats: { 'ranked-br-combined': { division: 99 } }
      };
      const result = adaptToDayBuckets(payload);
      expect(result.headerRank).toBe('Unknown');
    });
  });

  describe('Promotion Progression (ELO fallback for players outside the tracked top)', () => {
    test('exposes promotion_progression as promotionProgression when elo is null', () => {
      const payload = {
        ranked_stats: { 'ranked-br-combined': { division: 21, current_unreal_placement: 4597, promotion_progression: 50, elo: null } }
      };
      const result = adaptToDayBuckets(payload);
      expect(result.headerElo).toBe(0);
      expect(result.promotionProgression).toBe(50);
    });

    test('defaults promotionProgression to null when the field is absent', () => {
      const payload = {
        ranked_stats: { 'ranked-br-combined': { division: 15, elo: 1000 } }
      };
      expect(adaptToDayBuckets(payload).promotionProgression).toBeNull();
      expect(adaptToDayBuckets({}).promotionProgression).toBeNull();
    });
  });

  describe('Day Labeling (Date Logic)', () => {
    test('labels Today, Yesterday and formatted dates correctly', () => {
      const payload = {
        match_history: [
          { date: '2026-04-12T00:00:00Z', matches: [] },
          { date: '2026-04-11T00:00:00Z', matches: [] },
          { date: '2026-04-10T00:00:00Z', matches: [] }
        ]
      };
      const result = adaptToDayBuckets(payload);
      expect(result.dayBuckets[0].label).toBe('Today');
      expect(result.dayBuckets[1].label).toBe('Yesterday');
      expect(result.dayBuckets[2].label).toBe('April 10');
    });
  });

  describe('Match Type Resolution', () => {
    const mkMatch = (overrides) => ({
      playlist_id: 'habanero_solo',
      wins: 0, matches: 1, top_3_5_10: 0, top_6_12_25: 0,
      ranked_data: { ranking_id: 'ranked-br-combined' },
      ...overrides
    });

    test('single match — Victory (Solos)', () => {
      const payload = { match_history: [{ date: '2026-04-12T00:00:00Z', matches: [mkMatch({ wins: 1, top_3_5_10: 1, top_6_12_25: 1 })] }] };
      expect(adaptToDayBuckets(payload).dayBuckets[0].entries[0].type).toBe('Victory (Solos)');
    });

    test('single match — Top 10 (Solos) when top_3_5_10=1 and no win', () => {
      const payload = { match_history: [{ date: '2026-04-12T00:00:00Z', matches: [mkMatch({ top_3_5_10: 1, top_6_12_25: 1 })] }] };
      expect(adaptToDayBuckets(payload).dayBuckets[0].entries[0].type).toBe('Top 10 (Solos)');
    });

    test('single match — Top 25 (Solos) when only top_6_12_25=1', () => {
      const payload = { match_history: [{ date: '2026-04-12T00:00:00Z', matches: [mkMatch({ top_6_12_25: 1 })] }] };
      expect(adaptToDayBuckets(payload).dayBuckets[0].entries[0].type).toBe('Top 25 (Solos)');
    });

    test('single match — Defeat (Solos) when all zeros', () => {
      const payload = { match_history: [{ date: '2026-04-12T00:00:00Z', matches: [mkMatch()] }] };
      expect(adaptToDayBuckets(payload).dayBuckets[0].entries[0].type).toBe('Defeat (Solos)');
    });

    test('single match — Victory (Duos) from duo playlist', () => {
      const payload = { match_history: [{ date: '2026-04-12T00:00:00Z', matches: [mkMatch({ playlist_id: 'habanero_duo', wins: 1, top_3_5_10: 1, top_6_12_25: 1 })] }] };
      expect(adaptToDayBuckets(payload).dayBuckets[0].entries[0].type).toBe('Victory (Duos)');
    });

    test('single match — fallback to Solos for unknown playlist', () => {
      const payload = { match_history: [{ date: '2026-04-12T00:00:00Z', matches: [mkMatch({ playlist_id: 'unknown_mode' })] }] };
      expect(adaptToDayBuckets(payload).dayBuckets[0].entries[0].type).toBe('Defeat (Solos)');
    });

    test('grouped — 2 Wins · 1 Defeat: wins=2, top_3_5_10=2, top_6_12_25=2, matches=3', () => {
      const payload = { match_history: [{ date: '2026-04-12T00:00:00Z', matches: [mkMatch({ wins: 2, matches: 3, top_3_5_10: 2, top_6_12_25: 2 })] }] };
      expect(adaptToDayBuckets(payload).dayBuckets[0].entries[0].type).toBe('2 Wins · 1 Defeat (Solos)');
    });

    test('grouped — 1 Top 10 · 2 Defeats: wins=0, top_3_5_10=1, top_6_12_25=1, matches=3', () => {
      const payload = { match_history: [{ date: '2026-04-12T00:00:00Z', matches: [mkMatch({ wins: 0, matches: 3, top_3_5_10: 1, top_6_12_25: 1 })] }] };
      expect(adaptToDayBuckets(payload).dayBuckets[0].entries[0].type).toBe('1 Top 10 · 2 Defeats (Solos)');
    });

    test('grouped — 1 Win · 1 Top 10 (exclusive, no double-count): wins=1, top_3_5_10=2, top_6_12_25=2, matches=2', () => {
      const payload = { match_history: [{ date: '2026-04-12T00:00:00Z', matches: [mkMatch({ wins: 1, matches: 2, top_3_5_10: 2, top_6_12_25: 2 })] }] };
      expect(adaptToDayBuckets(payload).dayBuckets[0].entries[0].type).toBe('1 Win · 1 Top 10 (Solos)');
    });
  });

  describe('Core Transformation Logic (adaptToDayBuckets)', () => {
    const complexPayload = {
      cached_username: 'PlayerOne',
      ranked_stats: { 'ranked-br-combined': { division: 16, elo: 1200 } },
      match_history: [
        {
          date: '2026-04-12T00:00:00Z',
          overall: { wins: 10, matches: 20 },
          matches: [
            {
              last_modified: 1000,
              kills: 5,
              wins: 1, matches: 1,
              ranked_data: { ranking_id: 'ranked-br-combined', elo: 1150, division: 16 }
            },
            {
              last_modified: 2000,
              kills: 10,
              wins: 0, matches: 3,
              ranked_data: { ranking_id: 'ranked-br-combined', elo: 1200, division: 16 }
            },
            {
              last_modified: 500,
              ranked_data: { ranking_id: 'unranked' }
            }
          ]
        }
      ]
    };

    test('filters and sorts matches NEWEST FIRST', () => {
      const result = adaptToDayBuckets(complexPayload);
      const bucket = result.dayBuckets[0];

      expect(bucket.entries).toHaveLength(2);
      expect(bucket.entries[0].kills).toBe(10);
      expect(bucket.entries[1].kills).toBe(5);
    });

    test('handles grouped sessions correctly', () => {
      const result = adaptToDayBuckets(complexPayload);
      const groupedEntry = result.dayBuckets[0].entries[0];

      expect(groupedEntry.isGrouped).toBe(true);
      expect(groupedEntry.hasManualDelta).toBe(true);
      expect(groupedEntry.raw).toBe('×3');
      expect(groupedEntry.groupedCount).toBe(3);
    });

    test('computes daily winRate from ranked-only matches (1 win out of 4 ranked matches)', () => {
      const result = adaptToDayBuckets(complexPayload);
      expect(result.dayBuckets[0].winRate).toBe('25.0%');
      expect(result.dayBuckets[0].wins).toBe(1);
    });

    test('winRate is not contaminated by bucket.overall (cross-mode inflation regression)', () => {
      const result = adaptToDayBuckets(complexPayload);
      expect(result.dayBuckets[0].winRate).not.toBe('50.0%');
    });

    test('handles empty match history or buckets', () => {
      const emptyResult = adaptToDayBuckets({ match_history: [] });
      expect(emptyResult.dayBuckets).toEqual([]);

      const emptyBucketResult = adaptToDayBuckets({ match_history: [{ date: '2026-04-12T00:00:00Z', matches: [] }] });
      expect(emptyBucketResult.dayBuckets[0].entries).toHaveLength(0);
      expect(emptyBucketResult.dayBuckets[0].winRate).toBe('0%');
    });

    test('empty bucket passes headerElo through for downstream ELO calculations', () => {
      const payload = {
        ranked_stats: { 'ranked-br-combined': { division: 21, unreal_placement: 1, elo: 94072 } },
        match_history: [{ date: '2026-04-12T00:00:00Z', matches: [] }]
      };
      const result = adaptToDayBuckets(payload);
      expect(result.dayBuckets[0].headerElo).toBe(94072);
    });

    test('empty bucket headerElo is 0 when ranked_stats is absent', () => {
      const payload = { match_history: [{ date: '2026-04-12T00:00:00Z', matches: [] }] };
      const result = adaptToDayBuckets(payload);
      expect(result.dayBuckets[0].headerElo).toBe(0);
    });

    test('preserves source URL for provenance', () => {
      const result = adaptToDayBuckets({ match_history: [] }, 'https://custom-url.com');
      expect(result.url).toBe('https://custom-url.com');
    });

    test('handles total missing data (null/undefined) gracefully', () => {
      const result = adaptToDayBuckets({ ranked_stats: null, match_history: null });
      expect(result.headerRank).toBeNull();
      expect(result.dayBuckets).toEqual([]);
    });

    test('propagates cached_avatar as avatar when present', () => {
      const url = 'https://olitracker.com/cdn/avatars/abc123.png';
      const result = adaptToDayBuckets({ cached_avatar: url, match_history: [] });
      expect(result.avatar).toBe(url);
    });

    test('propagates avatar as null when cached_avatar is absent (scraper fallback shape)', () => {
      const result = adaptToDayBuckets({ match_history: [] });
      expect(result.avatar).toBeNull();
    });
  });

  describe('apiNetChange extraction from bucket.elo', () => {
    const mkBucketPayload = (eloObj) => ({
      match_history: [{
        date: '2026-04-12T00:00:00Z',
        elo: eloObj,
        matches: [{
          last_modified: 1000,
          kills: 3,
          ranked_data: { ranking_id: 'ranked-br-combined', elo: 34526, division: 21, unreal_placement: 9 }
        }]
      }]
    });

    test('extracts apiNetChange from bucket.elo["ranked-br-combined"].change when present', () => {
      const payload = mkBucketPayload({ 'ranked-br-combined': { start: 34049, end: 34526, change: 477 } });
      const result = adaptToDayBuckets(payload);
      expect(result.dayBuckets[0].apiNetChange).toBe(477);
    });

    test('apiNetChange is undefined when bucket.elo is absent', () => {
      const payload = mkBucketPayload(undefined);
      const result = adaptToDayBuckets(payload);
      expect(result.dayBuckets[0].apiNetChange).toBeUndefined();
    });

    test('apiNetChange is undefined when ranked-br-combined key missing in elo', () => {
      const payload = mkBucketPayload({ 'some-other-mode': { change: 100 } });
      const result = adaptToDayBuckets(payload);
      expect(result.dayBuckets[0].apiNetChange).toBeUndefined();
    });

    test('apiNetStart and apiNetEnd are extracted when all three elo fields are present', () => {
      const payload = mkBucketPayload({ 'ranked-br-combined': { start: 34049, end: 34526, change: 477 } });
      const result = adaptToDayBuckets(payload);
      expect(result.dayBuckets[0].apiNetStart).toBe(34049);
      expect(result.dayBuckets[0].apiNetEnd).toBe(34526);
    });

    test('season day-1: apiNetStart is null and apiNetEnd is set when start is null (new season pattern)', () => {
      const payload = mkBucketPayload({ 'ranked-br-combined': { start: null, end: 3603, change: null } });
      const result = adaptToDayBuckets(payload);
      expect(result.dayBuckets[0].apiNetChange).toBeNull();
      expect(result.dayBuckets[0].apiNetStart).toBeNull();
      expect(result.dayBuckets[0].apiNetEnd).toBe(3603);
    });

    test('apiNetStart and apiNetEnd are null when bucket.elo is absent', () => {
      const payload = mkBucketPayload(undefined);
      const result = adaptToDayBuckets(payload);
      expect(result.dayBuckets[0].apiNetStart).toBeNull();
      expect(result.dayBuckets[0].apiNetEnd).toBeNull();
    });
  });

  describe('Reload mode (mode = "reload")', () => {
    const reloadPayload = {
      cached_username: 'jake 0505',
      ranked_stats: {
        'ranked-br-combined': { division: 21, promotion_progression: 50, current_unreal_placement: 5422, elo: 3650 },
        ranked_blastberry_build: { division: 21, promotion_progression: 67, current_unreal_placement: 3, peak_unreal_placement: 3, elo: 64747 }
      },
      match_history: [{
        date: '2026-04-12T00:00:00Z',
        elo: {
          'ranked-blastberry-combined': { start: 63758, end: 64747, change: 989 },
          'ranked-br-combined': { start: 3000, end: 3650, change: 650 }
        },
        matches: [
          {
            playlist_id: 'playlist_habanero_nobuild_blendheaded_duos', wins: 1, matches: 1, top_3_5_10: 1, top_6_12_25: 1,
            kills: 4, outlived: 28, last_modified: 2000,
            ranked_data: { ranking_id: 'ranked-blastberry-combined', division: 21, unreal_placement: 4, elo: 64747 }
          },
          {
            playlist_id: 'playlist_nobuildbr_habanero_duo', wins: 0, matches: 1, top_3_5_10: 0, top_6_12_25: 0,
            kills: 1, outlived: 10, last_modified: 3000,
            ranked_data: { ranking_id: 'ranked-br-combined', division: 21, unreal_placement: 5422, elo: 3650 }
          }
        ]
      }]
    };

    test('reads header rank/ELO from the ranked_blastberry_build snapshot', () => {
      const result = adaptToDayBuckets(reloadPayload, '', 'reload');
      expect(result.headerElo).toBe(64747);
      expect(result.headerRank).toBe('#3 Unreal');
      expect(result.promotionProgression).toBe(67);
    });

    test('keeps only ranked-blastberry-combined matches (BR matches in the same bucket are excluded)', () => {
      const result = adaptToDayBuckets(reloadPayload, '', 'reload');
      const bucket = result.dayBuckets[0];
      expect(bucket.entries).toHaveLength(1);
      expect(bucket.entries[0].elo).toBe(64747);
      expect(bucket.entries[0].type).toBe('Victory (Duos)');
      expect(bucket.rank).toBe('#4 Unreal');
      expect(bucket.winRate).toBe('100.0%');
    });

    test('extracts apiNet* from bucket.elo["ranked-blastberry-combined"]', () => {
      const bucket = adaptToDayBuckets(reloadPayload, '', 'reload').dayBuckets[0];
      expect(bucket.apiNetChange).toBe(989);
      expect(bucket.apiNetStart).toBe(63758);
      expect(bucket.apiNetEnd).toBe(64747);
    });

    test('cold profile (ranked_stats = {}) yields headerElo 0 and null rank without throwing', () => {
      const result = adaptToDayBuckets({ cached_username: 'cold', ranked_stats: {}, match_history: [] }, '', 'reload');
      expect(result.headerElo).toBe(0);
      expect(result.headerRank).toBeNull();
      expect(result.dayBuckets).toEqual([]);
    });

    test('regression: default mode (br) ignores Reload data and reads the BR snapshot/ranking', () => {
      const result = adaptToDayBuckets(reloadPayload);
      expect(result.headerElo).toBe(3650);
      expect(result.dayBuckets[0].entries).toHaveLength(1);
      expect(result.dayBuckets[0].entries[0].elo).toBe(3650);
      expect(result.dayBuckets[0].apiNetChange).toBe(650);
    });
  });
});
