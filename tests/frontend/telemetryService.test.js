/**
 * @jest-environment jsdom
 */

describe('TelemetryService', () => {
  beforeEach(() => {
    jest.resetModules();
    // Pre-define dataLayer for safety
    window.dataLayer = [];
    require('../../public/js/services/telemetryService');
    // Overwrite the initialized gtag with a mock for testing the tracking function
    window.gtag = jest.fn();
  });

  test('trackTrackerEvent strips sensitive fields (Telemetry Shielding)', () => {
    const params = {
      player: 'nikov',
      role: 'admin',
      permissions: ['all'],
      scope: 'system'
    };

    window.trackTrackerEvent('test_event', params);

    expect(window.gtag).toHaveBeenCalledWith('event', 'test_event', expect.objectContaining({
      project: 'NikovTracker',
      player: 'nikov'
    }));

    const callArgs = window.gtag.mock.calls[0][2];
    expect(callArgs.role).toBeUndefined();
    expect(callArgs.permissions).toBeUndefined();
  });

  test('trackTrackerEvent includes project tag by default', () => {
    window.trackTrackerEvent('custom');
    expect(window.gtag).toHaveBeenCalledWith('event', 'custom', expect.objectContaining({
      project: 'NikovTracker'
    }));
  });
});
