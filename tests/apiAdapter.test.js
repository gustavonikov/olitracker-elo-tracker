const { adaptToDayBuckets } = require('../services/dataResolver/apiAdapter');

describe('API Adapter - adaptToDayBuckets', () => {
  beforeAll(() => {
    // Lock system time so "Today" / "Yesterday" is deterministic
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-04-11T12:00:00Z'));
  });

  afterAll(() => {
    jest.useRealTimers();
  });

  const generateMocks = (overrides = {}) => {
    return {
      cached_username: 'TestUser',
      ranked_stats: {
        'ranked-br-combined': {
          elo: 50000,
          division: 15,
          unreal_placement: null
        }
      },
      match_history: [
        {
          date: '2026-04-11T00:00:00+00:00', // Today
          overall: { wins: 1, matches: 2 },
          matches: [
            {
              last_modified: 1000,
              kills: 5,
              outlived: 40,
              playlist_id: 'playlist_nobuildbr_habanero_duo',
              ranked_data: { ranking_id: 'ranked-br-combined', elo: 50000, division: 15 }
            },
            {
              last_modified: 2000, // Newer match should come first in sorted output
              kills: 2,
              outlived: 80,
              playlist_id: 'playlist_nobuildbr_habanero_duo',
              ranked_data: { ranking_id: 'ranked-br-combined', elo: 50050, division: 16 }
            }
          ]
        },
        {
          date: '2026-04-10T00:00:00+00:00', // Yesterday
          overall: { wins: 0, matches: 1 },
          matches: [] // Handled gracefully
        },
        {
          date: '2026-04-01T00:00:00+00:00', // Older day
          overall: { wins: 0, matches: 0 },
          matches: [
            {
              last_modified: 500,
              kills: 10,
              outlived: 90,
              playlist_id: 'playlist_nobuildbr_habanero_solo',
              ranked_data: { ranking_id: 'ranked-br-combined', elo: 49000, division: 17, unreal_placement: 500 }
            }
          ]
        }
      ],
      ...overrides
    };
  };

  test('maps division codes to proper human readable ranks', () => {
    const payload = generateMocks();
    const result = adaptToDayBuckets(payload);
    
    expect(result.headerRank).toBe('Elite'); // Division 15
    expect(result.dayBuckets[0].rank).toBe('Champion'); // Picked newest match (last_modified: 2000, div: 16)
    expect(result.dayBuckets[2].rank).toBe('#500 Unreal'); // Division 17 + Unreal_placement
  });

  test('sorts matches newest-first by last_modified', () => {
    const payload = generateMocks();
    const result = adaptToDayBuckets(payload);
    
    const todayEntries = result.dayBuckets[0].entries;
    expect(todayEntries.length).toBe(2);
    // last_modified: 2000 should be the first entry
    expect(todayEntries[0].elo).toBe(50050); 
    expect(todayEntries[0].kills).toBe(2);
    // last_modified: 1000 should be the second
    expect(todayEntries[1].elo).toBe(50000); 
    expect(todayEntries[1].kills).toBe(5);
  });

  test('derives accurate relative day labels', () => {
    const result = adaptToDayBuckets(generateMocks());
    
    expect(result.dayBuckets[0].label).toBe('Today');
    expect(result.dayBuckets[1].label).toBe('Yesterday');
    expect(result.dayBuckets[2].label).toBe('April 1'); 
  });

  test('calculates correct winRate and handles zero division gracefully', () => {
    const result = adaptToDayBuckets(generateMocks());
    
    expect(result.dayBuckets[0].winRate).toBe('50.0%'); // 1 win / 2 overall matches
    expect(result.dayBuckets[1].winRate).toBe('0%'); // 0 wins / empty ranked matches
  });

  test('handles completely empty payload architectures safely', () => {
    const payload = {
      cached_username: 'Ghost'
      // missing ranked_stats
      // missing match_history
    };
    const result = adaptToDayBuckets(payload, 'http://test');
    
    expect(result.canonicalUsername).toBe('Ghost');
    expect(result.headerElo).toBe(0);
    expect(result.headerRank).toBeNull();
    expect(result.dayBuckets).toEqual([]);
    expect(result.url).toBe('http://test');
  });

  test('gracefully ignores non-ranked-br-combined matches', () => {
    const payload = generateMocks({
      match_history: [{
        date: '2026-04-11T00:00:00+00:00',
        matches: [
          { last_modified: 100, ranked_data: { ranking_id: 'unranked' } }
        ]
      }]
    });
    
    const result = adaptToDayBuckets(payload);
    expect(result.dayBuckets[0].entries.length).toBe(0); // Safely ignored
  });

  describe('entry grouping from m.matches field', () => {
    test('marks entries with m.matches > 1 as grouped with ×N raw prefix', () => {
      const payload = generateMocks({
        match_history: [{
          date: '2026-04-11T00:00:00+00:00',
          overall: { wins: 8, matches: 11 },
          matches: [
            {
              last_modified: 2000, matches: 10, kills: 113, outlived: 671,
              playlist_id: 'playlist_nobuildbr_habanero_duo',
              ranked_data: { ranking_id: 'ranked-br-combined', elo: 50000, division: 15 }
            },
            {
              last_modified: 1000, matches: 1, kills: 5, outlived: 40,
              playlist_id: 'playlist_nobuildbr_habanero_duo',
              ranked_data: { ranking_id: 'ranked-br-combined', elo: 49000, division: 15 }
            }
          ]
        }]
      });

      const entries = adaptToDayBuckets(payload).dayBuckets[0].entries;

      expect(entries[0].isGrouped).toBe(true);
      expect(entries[0].hasManualDelta).toBe(true);
      expect(entries[0].raw).toBe('×10');
      expect(entries[0].groupedCount).toBe(10);
    });

    test('leaves individual entries (m.matches === 1) with raw undefined', () => {
      const payload = generateMocks({
        match_history: [{
          date: '2026-04-11T00:00:00+00:00',
          overall: { wins: 1, matches: 1 },
          matches: [{
            last_modified: 1000, matches: 1, kills: 5, outlived: 40,
            playlist_id: 'playlist_nobuildbr_habanero_duo',
            ranked_data: { ranking_id: 'ranked-br-combined', elo: 50000, division: 15 }
          }]
        }]
      });

      const entries = adaptToDayBuckets(payload).dayBuckets[0].entries;

      expect(entries[0].isGrouped).toBe(false);
      expect(entries[0].hasManualDelta).toBe(false);
      expect(entries[0].raw).toBeUndefined();
    });
  });
});
