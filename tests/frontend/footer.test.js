/**
 * @jest-environment jsdom
 */

describe('FooterComponent', () => {
  beforeEach(() => {
    jest.resetModules();
    document.body.innerHTML = '<div id="footer-container"></div>';
    // The footer IIFE runs on require.
    require('../../public/js/components/footer');
  });

  test('initializes and injects footer elements into container', () => {
    const footer = document.querySelector('.page-footer');
    expect(footer).not.toBeNull();
    expect(document.getElementById('app-tooltip')).not.toBeNull();
  });

  test('tooltip becomes visible on mouseover', () => {
    const trigger = document.createElement('div');
    trigger.setAttribute('data-tooltip', 'Helpful Tip');
    document.body.appendChild(trigger);
    
    const tip = document.getElementById('app-tooltip');

    const event = new MouseEvent('mouseover', {
      bubbles: true,
      cancelable: true,
      view: window
    });
    
    trigger.dispatchEvent(event);

    expect(tip.innerHTML).toBe('Helpful Tip');
    expect(tip.classList.contains('visible')).toBe(true);
  });
});
