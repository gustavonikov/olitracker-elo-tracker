const { get } = require('../utils/httpClient');

describe('HTTP Client - get', () => {
  let originalFetch;

  beforeAll(() => {
    originalFetch = global.fetch;
    // We mock logger to prevent console noise during tests
    jest.mock('../utils/logger', () => ({
      info: jest.fn(),
      error: jest.fn()
    }));
  });

  afterAll(() => {
    global.fetch = originalFetch;
    jest.unmock('../utils/logger');
  });

  beforeEach(() => {
    global.fetch = jest.fn();
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.clearAllMocks();
  });

  test('successfully resolves JSON data and propagates headers', async () => {
    global.fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: new Headers({ 'x-test-header': 'abc' }),
      json: async () => ({ success: true })
    });

    const response = await get('https://api.test/data');
    
    expect(response.status).toBe(200);
    expect(response.data).toEqual({ success: true });
    expect(response.headers.get('x-test-header')).toBe('abc');
    expect(global.fetch).toHaveBeenCalledWith('https://api.test/data', expect.objectContaining({
      method: 'GET',
      headers: expect.objectContaining({ 'Accept': 'application/json' })
    }));
  });

  test('normalizes non-2xx responses into AppError-like shapes with .status', async () => {
    global.fetch.mockResolvedValueOnce({
      ok: false,
      status: 429,
      statusText: 'Too Many Requests',
      text: async () => 'Rate limit exceeded'
    });

    try {
      await get('https://api.test/429');
      fail('Should have thrown an error');
    } catch (err) {
      expect(err.message).toBe('HTTP 429: Too Many Requests');
      expect(err.status).toBe(429);
      expect(err.body).toBe('Rate limit exceeded');
    }
  });

  test('handles abort timeouts gracefully, throwing 408', async () => {
    // Mock a fetch that never resolves organically
    global.fetch.mockImplementationOnce(() => new Promise(() => {}));

    const fetchPromise = get('https://api.test/timeout', { timeout: 1000 });
    
    // Fast forward past the 1000ms timeout
    jest.advanceTimersByTime(1100);

    try {
      // Because we mocked fetch, the AbortController signal won't actually abort the internal promise
      // In a real env, Node fetch throws AbortError when signal is aborted. 
      // We need to simulate that native behavior for the catch block:
    } catch (e) {}

    // To properly simulate the abort scenario in Jest without a real fetch engine:
    global.fetch.mockRejectedValueOnce({ name: 'AbortError' });
    
    try {
      await get('https://api.test/timeout-sim');
      fail('Should have thrown timeout error');
    } catch (err) {
      expect(err.status).toBe(408);
      expect(err.message).toMatch(/timed out after/);
    }
  });

  test('passes through generic network errors', async () => {
    global.fetch.mockRejectedValueOnce(new Error('ECONNREFUSED'));

    await expect(get('https://api.test/down')).rejects.toThrow('ECONNREFUSED');
  });
});
