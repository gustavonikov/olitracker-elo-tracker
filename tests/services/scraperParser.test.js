/**
 * scraperParser.test.js - Validating HTML parsing resilience.
 */

const { parsePlayerPage, parseLeaderboardPage } = require('../../services/dataResolver/scraperParser');

describe('ScraperParser — HTML Intelligence Suite', () => {
  const mockHtmlHeader = `
    <html>
      <head><title>Nikov暁's Fortnite Stats • Oli Tracker</title></head>
      <body>
        <h2 class="text-3xl font-bold"> Nikov暁 </h2>
        <div>#42 Unreal</div>
        <div>1200 ELO</div>
  `;

  describe('extractCanonicalUsername', () => {
    test('resolves name from h2 tag', () => {
      const html = '<html><body><h2 class="text-3xl font-bold">RealName</h2></body></html>';
      const res = parsePlayerPage(html, 'fallback');
      expect(res.canonicalUsername).toBe('RealName');
    });

    test('resolves from title if h2 is missing (apostrophe Case)', () => {
      const html = '<html><head><title>TitleName\'s Stats</title></head><body></body></html>';
      const res = parsePlayerPage(html, 'fallback');
      expect(res.canonicalUsername).toBe('TitleName');
    });

    test('resolves from title if h2 is missing (bullet Case)', () => {
      const html = '<html><head><title>BulletName • Tracker</title></head><body></body></html>';
      const res = parsePlayerPage(html, 'fallback');
      expect(res.canonicalUsername).toBe('BulletName');
    });

    test('avoids brand names and reverts to fallback', () => {
      const html = '<html><body><h2 class="text-3xl font-bold">Oli Tracker</h2></body></html>';
      const res = parsePlayerPage(html, 'original');
      expect(res.canonicalUsername).toBe('original');
    });
  });

  describe('Header Info Extraction', () => {
    test('extracts rank and ELO from header', () => {
      const res = parsePlayerPage(mockHtmlHeader + '</body></html>', 'user');
      expect(res.headerRank).toBe('#42 Unreal');
      expect(res.headerElo).toBe(1200);
    });

    test('parses comma-formatted ELO correctly (regression: 67,991 must not parse as 991)', () => {
      const html = `
        <html><body>
          <div>#4 Unreal</div>
          <div>67,991 ELO</div>
        </body></html>
      `;
      const res = parsePlayerPage(html, 'GH TynnKz');
      expect(res.headerElo).toBe(67991);
    });

    test('does not bleed ELO digits into rank string when rank and ELO appear in same div text', () => {
      const html = `
        <html><body>
          <div>#4 Unreal 67,991 ELO</div>
        </body></html>
      `;
      const res = parsePlayerPage(html, 'GH TynnKz');
      expect(res.headerRank).toBe('#4 Unreal');
      expect(res.headerElo).toBe(67991);
    });
  });

  describe('Day Buckets & Match Logic', () => {
    test('handles Session Recap headers and date normalization', () => {
      jest.useFakeTimers().setSystemTime(new Date('2026-04-12T12:00:00Z'));
      const html = `
        ${mockHtmlHeader}
        <div class="bg-base-600"> Session Recap Today | 100% Win Rate | 1 Wins | 1 Matches </div>
        <div class="bg-base-600 win-outline">
           <div>Victory Solo</div>
           <span>1250 ELO +50</span>
           Kills 5 | Outlived 99
        </div>
        </body></html>
      `;
      const res = parsePlayerPage(html, 'user');
      const bucket = res.dayBuckets.find(b => b.label === 'April 12');

      expect(bucket).toBeDefined();
      expect(bucket.winRate).toBe('100%');
      expect(bucket.wins).toBe(1);
      expect(bucket.entries[0].type).toBe('Victory (Solo)');
      expect(bucket.entries[0].elo).toBe(1250);
      expect(bucket.entries[0].change).toBe(0); // Format A sets change to 0

      jest.useRealTimers();
    });

    test('parses Format B (Explicit Delta)', () => {
      const html = `
        ${mockHtmlHeader}
        <div class="bg-base-600 loss-outline">
          <div>Defeat Duos</div>
          1100 ELO -20 Kills 2
        </div>
        </body></html>
      `;
      const res = parsePlayerPage(html, 'user');
      const entry = res.dayBuckets[0].entries[0];
      expect(entry.elo).toBe(1100);
      expect(entry.change).toBe(-20);
      expect(entry.type).toBe('Defeat (Duos)');
    });

    test('parses Format C (Grouped Matches)', () => {
      const html = `
        ${mockHtmlHeader}
        <div class="bg-base-600 grouped-outline">
          <div>3 Matches | 1150 ELO</div>
          <div>Top 5 Trios</div>
        </div>
        </body></html>
      `;
      const res = parsePlayerPage(html, 'user');
      const entry = res.dayBuckets[0].entries[0];
      expect(entry.elo).toBe(1150);
      expect(entry.isGrouped).toBe(true);
      expect(entry.groupedCount).toBe(3);
      expect(entry.type).toBe('Top 5 (Trios)');
    });

    test('handles Yesterday normalization', () => {
      jest.useFakeTimers().setSystemTime(new Date('2026-04-12T12:00:00Z'));
      const html = `
        ${mockHtmlHeader}
        <div class="bg-base-600"> Session Recap Yesterday | 0 Wins </div>
        </body></html>
      `;
      const res = parsePlayerPage(html, 'user');
      const bucket = res.dayBuckets.find(b => b.label === 'April 11');
      expect(bucket).toBeDefined();
      jest.useRealTimers();
    });
  });

  describe('Leaderboard Parsing', () => {
    test('extracts top 100 players correctly', () => {
      let html = '<table><tbody>';
      for (let i = 1; i <= 3; i++) {
        html += `
          <tr class="leaderboard-player-row">
            <td class="leaderboard-rank-cell">#${i}</td>
            <td><a href="/stats/user${i}"> Player${i} </a></td>
            <td>${2000 - i}</td>
          </tr>
        `;
      }
      html += '</tbody></table>';

      const players = parseLeaderboardPage(html);
      expect(players).toHaveLength(3);
      expect(players[0].name).toBe('Player1');
      expect(players[0].rank).toBe(1);
      expect(players[0].elo).toBe(1999);
    });

    test('handles empty leaderboard gracefully', () => {
      const players = parseLeaderboardPage('<div>No players</div>');
      expect(players).toEqual([]);
    });

    test('filters out duplicates and sorts by rank', () => {
      const html = `
          <table><tbody>
            <tr class="leaderboard-player-row">
              <td class="leaderboard-rank-cell">#2</td>
              <td><a href="/stats/p2">P2</a></td>
              <td>1500</td>
            </tr>
            <tr class="leaderboard-player-row">
              <td class="leaderboard-rank-cell">#1</td>
              <td><a href="/stats/p1">P1</a></td>
              <td>1600</td>
            </tr>
            <tr class="leaderboard-player-row">
              <td class="leaderboard-rank-cell">#1</td>
              <td><a href="/stats/p1">P1</a></td>
              <td>1600</td>
            </tr>
          </tbody></table>
        `;
      const players = parseLeaderboardPage(html);
      expect(players).toHaveLength(2);
      expect(players[0].rank).toBe(1);
    });
  });
});
