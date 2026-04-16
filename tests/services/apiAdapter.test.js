/**
 * apiAdapter.test.js - Multi-layered validation for data normalization.
 */

const { adaptToDayBuckets, DIVISION_MAP: _DIVISION_MAP } = require('../../services/dataResolver/apiAdapter');

describe('ApiAdapter — Data Normalization Suite', () => {
  const now = new Date('2026-04-12T12:00:00Z'); // Fixed baseline for "Today/Yesterday" tests

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(now);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('Rank String Resolution', () => {
    test('maps division ID to human rank', () => {
      // Small trick: We access internal getRankString via adaptToDayBuckets or by mocking DIVISION_MAP if exported
      // Since adaptToDayBuckets uses it for header, we can test via payload.
      const payload = {
        ranked_stats: { 'ranked-br-combined': { division: 15, elo: 1000 } }
      };
      const result = adaptToDayBuckets(payload);
      expect(result.headerRank).toBe('Elite');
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
    });

    test('fallbacks to Unknown for invalid division', () => {
      const payload = {
        ranked_stats: { 'ranked-br-combined': { division: 99 } }
      };
      const result = adaptToDayBuckets(payload);
      expect(result.headerRank).toBe('Unknown');
    });
  });

  describe('Day Labeling (Date Logic)', () => {
    test('labels Today, Yesterday and formatted dates correctly', () => {
      const payload = {
        match_history: [
          { date: '2026-04-12T00:00:00Z', matches: [] }, // Today
          { date: '2026-04-11T00:00:00Z', matches: [] }, // Yesterday
          { date: '2026-04-10T00:00:00Z', matches: [] }  // April 10
        ]
      };
      const result = adaptToDayBuckets(payload);
      expect(result.dayBuckets[0].label).toBe('Today');
      expect(result.dayBuckets[1].label).toBe('Yesterday');
      expect(result.dayBuckets[2].label).toBe('April 10');
    });
  });

  describe('Playlist Type Extraction', () => {
    test('extracts mode from playlist_id', () => {
      const payload = {
        match_history: [{
          date: '2026-04-12T00:00:00Z',
          matches: [
            { playlist_id: 'habanero_squad', ranked_data: { ranking_id: 'ranked-br-combined' } },
            { playlist_id: 'habanero_duo', ranked_data: { ranking_id: 'ranked-br-combined' } }
          ]
        }]
      };
      const result = adaptToDayBuckets(payload);
      expect(result.dayBuckets[0].entries[0].type).toBe('squad');
      expect(result.dayBuckets[0].entries[1].type).toBe('duo');
    });

    test('fallback to solo for unknown playlists', () => {
      const payload = {
        match_history: [{
          date: '2026-04-12T00:00:00Z',
          matches: [{ playlist_id: 'unknown_mode', ranked_data: { ranking_id: 'ranked-br-combined' } }]
        }]
      };
      const result = adaptToDayBuckets(payload);
      expect(result.dayBuckets[0].entries[0].type).toBe('solo');
    });
  });

  describe('Core Transformation Logic (adaptToDayBuckets)', () => {
    const complexPayload = {
      cached_username: 'PlayerOne',
      ranked_stats: { 'ranked-br-combined': { division: 16, elo: 1200 } },
      match_history: [
        {
          date: '2026-04-12T00:00:00Z',
          overall: { wins: 1, matches: 2 },
          matches: [
            {
              last_modified: 1000,
              kills: 5,
              ranked_data: { ranking_id: 'ranked-br-combined', elo: 1150, division: 16 }
            },
            {
              last_modified: 2000,
              kills: 10,
              matches: 3, // Grouped session
              ranked_data: { ranking_id: 'ranked-br-combined', elo: 1200, division: 16 }
            },
            {
              last_modified: 500,
              ranked_data: { ranking_id: 'unranked' } // Should be filtered out
            }
          ]
        }
      ]
    };

    test('filters and sorts matches NEWEST FIRST', () => {
      const result = adaptToDayBuckets(complexPayload);
      const bucket = result.dayBuckets[0];

      expect(bucket.entries).toHaveLength(2); // Filtered out 'unranked'
      // Sort verify: 2000 (newest) should be index 0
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

    test('computes daily winRate correctly', () => {
      const result = adaptToDayBuckets(complexPayload);
      expect(result.dayBuckets[0].winRate).toBe('50.0%');
    });

    test('handles empty match history or buckets', () => {
      const emptyResult = adaptToDayBuckets({ match_history: [] });
      expect(emptyResult.dayBuckets).toEqual([]);

      const emptyBucketResult = adaptToDayBuckets({ match_history: [{ date: '2026-04-12T00:00:00Z', matches: [] }] });
      expect(emptyBucketResult.dayBuckets[0].entries).toHaveLength(0);
      expect(emptyBucketResult.dayBuckets[0].winRate).toBe('0%');
    });

    test('preserves source URL for provenance', () => {
      const result = adaptToDayBuckets({ match_history: [] }, 'https://custom-url.com');
      expect(result.url).toBe('https://custom-url.com');
    });

    test('handles total missing data (null/undefined) gracefully', () => {
      // Branch 64: missing rankedData
      const result = adaptToDayBuckets({ ranked_stats: null, match_history: null });
      expect(result.headerRank).toBeNull();
      expect(result.dayBuckets).toEqual([]);
    });
  });
});
