/**
 * @file securityService.test.js
 * @description Unit tests for the SecurityService (Circuit Breaker).
 */

const CONFIG = require('../../config/config');
let SecurityService;
let statsService;

describe('SecurityService — Circuit Breaker', () => {
  const now = new Date('2026-04-13T12:00:00Z').getTime();

  beforeAll(() => {
    jest.mock('../../utils/logger', () => ({
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn()
    }));
    jest.mock('../../services/statsService');
    statsService = require('../../services/statsService');
  });

  afterAll(() => {
    jest.unmock('../../utils/logger');
    jest.unmock('../../services/statsService');
  });

  beforeEach(() => {
    jest.resetModules();
    jest.useFakeTimers();
    jest.setSystemTime(now);
    SecurityService = require('../../services/securityService');
    statsService = require('../../services/statsService');
    statsService.getAllStats.mockResolvedValue({ recentErrors: [] });
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.clearAllMocks();
  });

  test('should initially be inactive', async () => {
    const active = await SecurityService.isLockdownActive();
    expect(active).toBe(false);
  });

  test('should enter lockdown if 3 errors occur within a 5-minute window', async () => {
    const errorTime = now - 1000;
    statsService.getAllStats.mockResolvedValueOnce({
      recentErrors: [
        { time: new Date(errorTime).toISOString() },
        { time: new Date(errorTime - 60000).toISOString() }, // 1m ago
        { time: new Date(errorTime - 120000).toISOString() } // 2m ago
      ]
    });

    const active = await SecurityService.isLockdownActive();
    expect(active).toBe(true);
    expect(SecurityService.getLockdownRemaining()).toBe(CONFIG.SECURITY.LOCKDOWN_DURATION_MS);
  });

  test('should NOT enter lockdown if errors are spread apart (>5m)', async () => {
    const errorTime = now - 1000;
    statsService.getAllStats.mockResolvedValueOnce({
      recentErrors: [
        { time: new Date(errorTime).toISOString() },
        { time: new Date(errorTime - 400000).toISOString() }, // 6.6m ago
        { time: new Date(errorTime - 800000).toISOString() } // 13m ago
      ]
    });

    const active = await SecurityService.isLockdownActive();
    expect(active).toBe(false);
  });

  test('should NOT enter lockdown if less than 3 errors exist', async () => {
    statsService.getAllStats.mockResolvedValueOnce({
      recentErrors: [
        { time: new Date(now - 1000).toISOString() },
        { time: new Date(now - 2000).toISOString() }
      ]
    });

    const active = await SecurityService.isLockdownActive();
    expect(active).toBe(false);
  });

  test('should utilize local memory for 2 minutes before re-checking Redis', async () => {
    statsService.getAllStats.mockResolvedValue({ recentErrors: [] });

    // 1st Check: calls Redis
    await SecurityService.isLockdownActive();
    expect(statsService.getAllStats).toHaveBeenCalledTimes(1);

    // 2nd Check: 1 minute later, should NOT call Redis
    jest.advanceTimersByTime(60000);
    await SecurityService.isLockdownActive();
    expect(statsService.getAllStats).toHaveBeenCalledTimes(1);

    // 3rd Check: 2.1 minutes later, should call Redis again
    jest.advanceTimersByTime(61000);
    await SecurityService.isLockdownActive();
    expect(statsService.getAllStats).toHaveBeenCalledTimes(2);
  });

  test('resetLockdown() should clear the lockdown state immediately', async () => {
    // Force lockdown
    const errorTime = now - 1000;
    statsService.getAllStats.mockResolvedValueOnce({
      recentErrors: [
        { time: new Date(errorTime).toISOString() },
        { time: new Date(errorTime - 10000).toISOString() },
        { time: new Date(errorTime - 20000).toISOString() }
      ]
    });

    await SecurityService.isLockdownActive();
    expect(SecurityService.getLockdownRemaining()).toBeGreaterThan(0);

    SecurityService.resetLockdown();
    expect(SecurityService.getLockdownRemaining()).toBe(0);

    // Should allow re-checking Redis immediately after reset
    statsService.getAllStats.mockResolvedValueOnce({ recentErrors: [] });
    await SecurityService.isLockdownActive();
    expect(statsService.getAllStats).toHaveBeenCalledTimes(2);
  });
});
