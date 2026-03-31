/**
 * @jest-environment jsdom
 */

// Mock de utilitários e favoritos que o renderer espera no escopo global do browser
global.escapeHtml = (str) => String(str).replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":"&#39;"}[m]));
global.getFavorites = () => [];

const CardRenderer = require('../public/js/renderers/cardRenderer');

describe('CardRenderer - Final UI Suite', () => {

  test('buildDayCard should generate HTML with rank badges, name, and icons', () => {
    const mockDay = {
      label: 'Today', netChange: '+50', totalMatches: 2,
      entries: ['+25|1|50|Victory Royale', '+25|2|40|Top Placement'],
      currentElo: 2500, rank: '#5 Elite'
    };
    const mockNext = { targetRank: '#4', targetElo: 2600, eloNeeded: 100 };

    const html = CardRenderer.buildDayCard(mockDay, 'RealNikov', 'http://test.com', true, mockNext);

    // Verificação de TUDO: Nome, Rank, Badges, e os Ícones de Status
    expect(html).toContain('RealNikov');
    expect(html).toContain('#5 Elite');
    expect(html).toContain('Next: <strong>#4</strong>');
    expect(html).toContain('🏆'); // Ícone de Victory (detectado via split[3] === 'Victory Royale')
    expect(html).toContain('✨'); // Ícone de Top Placement
  });

  test('buildDayCard should show empty match notice when entries are empty', () => {
    // Cenário onde o scraper retorna um dia sem partidas (vazio)
    const mockDay = { label: 'Today', netChange: '0', entries: [] };
    const html = CardRenderer.buildDayCard(mockDay, 'Empty', 'http://test.com', true);
    
    expect(html).toContain('No matches recorded yet.');
  });

  test('buildDayCard should correctly switch to Overlay layout (showName=false)', () => {
    const mockDay = { label: 'Overlay', netChange: '+10', entries: ['+10|0|0|Win'] };
    const html = CardRenderer.buildDayCard(mockDay, 'Nikov', 'http://foo', false);

    expect(html).not.toContain('result-player-name');
    expect(html).toContain('session-notice');
  });

  test('buildDayCard should generate cycling HTML for grouped matches', () => {
    const mockDay = { label: 'Today', netChange: '+100', totalMatches: 5, entries: ['×5:100|0|0|grouped'] };
    const html = CardRenderer.buildDayCard(mockDay, 'RealNikov', 'http://test.com', true);
    
    expect(html).toContain('chip-grouped');
    expect(html).toContain('cycler-elo');
    expect(html).toContain('×5');
  });

  test('buildDayCard should correctly calculate CSS classes for ELO change', () => {
    const mockDay = { label: 'Today', netChange: '-10', entries: ['-10|0|10|Loss'] };
    const html = CardRenderer.buildDayCard(mockDay, 'Loser', 'http://test.com', false);
    
    expect(html).toContain('elo-change negative');
    expect(html).toContain('😞'); // Ícone de Derrota
  });
});
