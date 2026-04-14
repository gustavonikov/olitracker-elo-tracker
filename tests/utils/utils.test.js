/**
 * @file utils.test.js
 * @description Unit tests for general-purpose utility functions.
 */

const Utils = require('../../utils/utils');
const logger = require('../../utils/logger');

jest.mock('../../utils/logger', () => ({
  error: jest.fn()
}));

describe('Utils — General Helpers', () => {

  describe('isEpicId()', () => {
    test('returns true for valid 32-char hex string', () => {
      expect(Utils.isEpicId('b897818f564847dfa3af3a2d07a123ca')).toBe(true);
      expect(Utils.isEpicId('B897818F564847DFA3AF3A2D07A123CA')).toBe(true);
    });

    test('returns false for non-hex or incorrect length', () => {
      expect(Utils.isEpicId('Nikov')).toBe(false);
      expect(Utils.isEpicId('z897818f564847dfa3af3a2d07a123ca')).toBe(false); // 'z' is not hex
      expect(Utils.isEpicId('b897818f564847dfa3af3a2d07a123c')).toBe(false);  // 31 chars
    });
  });

  describe('formatLocation()', () => {
    test('formats valid city, country and IP correctly', () => {
      const headers = {
        'x-vercel-ip-city': 'Sao%20Paulo',
        'x-vercel-ip-country': 'BR',
        'x-forwarded-for': '1.2.3.4, 5.6.7.8'
      };
      const result = Utils.formatLocation(headers);
      expect(result).toBe('Sao Paulo, BR | IP: 1.2.3.4');
    });

    test('falls back to Localhost/Unknown when headers are missing', () => {
      const result = Utils.formatLocation({});
      expect(result).toBe('Localhost/Unknown | IP: ?.?.?.?');
    });

    test('handles city without country', () => {
      const headers = {
        'x-vercel-ip-city': 'London',
        'x-forwarded-for': '8.8.8.8'
      };
      const result = Utils.formatLocation(headers);
      expect(result).toBe('London | IP: 8.8.8.8');
    });
  });

  describe('logError()', () => {
    test('logs formatted message with module prefix', () => {
      Utils.logError('TestModule', 'Failed to fetch', new Error('Network Error'));
      expect(logger.error).toHaveBeenCalledWith('[TestModule] ❌ Failed to fetch: Network Error');
    });

    test('handles string errors gracefully', () => {
      Utils.logError('TestModule', 'Bad state', 'Internal crash');
      expect(logger.error).toHaveBeenCalledWith('[TestModule] ❌ Bad state: Internal crash');
    });
  });

  describe('sleep()', () => {
    test('resolves after specified time', async () => {
      jest.useFakeTimers();
      const spy = jest.fn();
      Utils.sleep(100).then(spy);
      
      expect(spy).not.toHaveBeenCalled();
      jest.advanceTimersByTime(100);
      
      await Promise.resolve(); // flush microtasks
      expect(spy).toHaveBeenCalled();
      jest.useRealTimers();
    });
  });
});
