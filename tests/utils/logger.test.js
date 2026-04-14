/**
 * @file logger.test.js
 * @description Unit tests for the logger utility.
 */

describe('Logger Utility', () => {
  let originalEnv;
  let originalConsole;

  beforeEach(() => {
    jest.resetModules();
    originalEnv = { ...process.env };
    originalConsole = { ...console };
    console.log = jest.fn();
    console.warn = jest.fn();
    console.error = jest.fn();
  });

  afterEach(() => {
    process.env = originalEnv;
    Object.assign(console, originalConsole);
  });

  test('uses console.log in Vercel environment (Clear Text Mode)', () => {
    process.env.VERCEL = '1';
    const logger = require('../../utils/logger');
    
    logger.info('Test Info');
    expect(console.log).toHaveBeenCalledWith('Test Info', '');

    logger.error('Test Error', { code: 500 });
    expect(console.error).toHaveBeenCalledWith('Test Error', { code: 500 });
  });

  test('uses pino in local environment', () => {
    delete process.env.VERCEL;
    const pino = require('pino');
    jest.mock('pino', () => {
      const mockPino = {
        info: jest.fn(),
        warn: jest.fn(),
        error: jest.fn()
      };
      return jest.fn(() => mockPino);
    });

    const logger = require('../../utils/logger');
    logger.info('Pino Info');
    
    // Success depends on whether require() returns the pino instance
    // Since we mock it, we can check if the mock was called.
    expect(pino).toHaveBeenCalled();
  });
});
