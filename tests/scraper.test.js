const scraper = require('../scraper');

describe('Scraper - Combined Suite (Basic + Edge)', () => {
  let mockGot;

  beforeEach(() => {
    mockGot = jest.fn();
    scraper.__injectMockInstance(mockGot);
    jest.clearAllMocks();
  });

  test('scrapeTopPlayers should parse leaderboard rows accurately', async () => {
    const mockHtml = `
      <table>
        <tr class="leaderboard-player-row">
          <td class="leaderboard-rank-cell">#1</td>
          <td><a href="/stats/user1">RealNikov</a></td>
          <td>45,000</td>
        </tr>
      </table>
    `;
    mockGot.mockResolvedValue({ body: mockHtml });
    const players = await scraper.scrapeTopPlayers();
    expect(players[0]).toEqual({ rank: 1, name: 'RealNikov', elo: 45000 });
  });

  test('scrapePlayerElo should parse matches, normalized name, kills and outlived data', async () => {
    const mockHtml = `
      <title>RealNikov's Tracker • Fortnite Ranked Stats</title>
      <div class="bg-base-600 win-outlinee">
        <span>#1 Elite 1200 ELO +50</span>
        <div>Victory (Solo)</div>
        Kills 5 Outlived 99
      </div>
      <div class="bg-base-600 loss-outlinee">
        <span>#1 Elite 1150 ELO -10</span>
        <div>Defeat</div>
      </div>
    `;
    mockGot.mockResolvedValue({ body: mockHtml });

    const result = await scraper.scrapePlayerElo('nikov');
    
    // Teste de Normalização de Nome (do Title)
    expect(result.username).toBe('RealNikov');
    
    // Teste de ELO e Datas
    expect(result.days[0].currentElo).toBe(1200);
    expect(result.days[0].entries).toHaveLength(2);
    
    // Teste de Stats (Kills/Outlived)
    const firstMatch = result.rawBuckets[0].entries[0];
    expect(firstMatch.kills).toBe(5);
    expect(firstMatch.outlived).toBe(99);
    expect(firstMatch.type).toBe('Victory (Solo)');
  });

  test('should correctly parse Grouped matches (×N)', async () => {
    const mockHtml = `
      <title>Player Tracker</title>
      <div class="bg-base-600 grouped-outlinee">
        3 Matches Grouped 400 ELO
      </div>
    `;
    mockGot.mockResolvedValue({ body: mockHtml });
    const result = await scraper.scrapePlayerElo('Player');
    const entry = result.rawBuckets[0].entries[0];
    expect(entry.isGrouped).toBe(true);
    expect(entry.groupedCount).toBe(3);
    expect(entry.raw).toBe('×3');
  });
});
