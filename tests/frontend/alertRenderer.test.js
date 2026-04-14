/**
 * @jest-environment jsdom
 */

describe('AlertRenderer', () => {
  beforeEach(() => {
    jest.resetModules();
    require('../../public/js/renderers/alertRenderer');
  });

  test('renderServiceBlock returns HTML with escaped inputs', () => {
    // Mock global escapeHtml if not present (it's usually in utils.js)
    global.escapeHtml = (str) => str.replace(/</g, '&lt;');

    const html = window.AlertRenderer.renderServiceBlock('<script>', 'External Block');
    
    expect(html).toContain('&lt;script>');
    expect(html).toContain('External Block');
    expect(html).toContain('Connectivity Issue');
    expect(html).toContain('alert-card-blocked');
  });

  test('renderServiceBlock uses default submessage if none provided', () => {
    const html = window.AlertRenderer.renderServiceBlock('User', 'Msg');
    expect(html).toContain('Access usually restores automatically');
  });
});
