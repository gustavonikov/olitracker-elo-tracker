/**
 * PlayerController — Overlay Tests (V6.2 — Ownership Guard)
 *
 * Tests the getOverlayStats method:
 *   - UUID Guard: rejects non-UUID identifiers with 400
 *   - UUID Fast-Path: accepts 32-char hex IDs and proceeds to playerService
 *   - Ownership Guard: non-admins restricted to their own epicId (with Redis migration fallback)
 */

jest.mock('../../utils/logger', () => ({
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
  debug: jest.fn()
}));
jest.mock('../../services/playerService');
jest.mock('../../services/adminService', () => ({
  getOverlayConfig: jest.fn()
}));
jest.mock('../../services/statsService', () => ({
  recordOverlayActivity:       jest.fn(),
  getActiveUniquePlayersCount: jest.fn()
}));
jest.mock('../../utils/utils', () => ({
  formatLocation: jest.fn().mockReturnValue('Test | IP: 0.0.0.0'),
  isEpicId:       (str) => /^[0-9a-f]{32}$/i.test(str)
}));

const playerController = require('../../controllers/playerController');
const playerService    = require('../../services/playerService');
const adminService     = require('../../services/adminService');
const statsService     = require('../../services/statsService');

// --- Shared helpers ---
const MOCK_UUID       = 'b897818f564847dfa3af3a2d07a123ca'; // 32-char hex
const MOCK_USERNAME   = 'nazctrl';
const MOCK_OVERLAY_CONFIG = {
  api:    { min: 10000, max: 30000, step: 0.3 },
  scraper:{ min: 30000, max: 110000, step: 0.3 },
  allowedPlayers: [MOCK_USERNAME],
  hibernatedPlayers: []
};
const MOCK_PLAYER_DATA = {
  username: MOCK_USERNAME,
  days: [{ label: 'Today', netChange: '+80', entries: [], currentElo: 45000 }],
  eloChanged: false,
  idleTime: 0
};

const mockRes = () => {
  const res = {};
  res.status    = jest.fn().mockReturnValue(res);
  res.json      = jest.fn().mockReturnValue(res);
  res.setHeader = jest.fn();
  return res;
};

const makeReq = (id, query = {}, user = { role: 'admin', epicId: MOCK_UUID }) => ({
  params: { id },
  query:  { platform: 'twitch', trigger: 'test', ...query },
  headers: {},
  user
});

describe('PlayerController — getOverlayStats (UUID Guard)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    adminService.getOverlayConfig.mockResolvedValue(MOCK_OVERLAY_CONFIG);
    statsService.recordOverlayActivity.mockResolvedValue(undefined);
    statsService.getActiveUniquePlayersCount.mockResolvedValue(1);
  });

  // ─── Guard: rejects non-UUID identifiers ────────────────────────────────

  test('returns 400 when overlay link uses a display name instead of epicId', async () => {
    const req = makeReq(MOCK_USERNAME);
    const res = mockRes();

    await playerController.getOverlayStats(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'update_link' })
    );
    expect(playerService.getPlayerData).not.toHaveBeenCalled();
  });

  test('returns 400 for empty identifier', async () => {
    const req = makeReq('');
    const res = mockRes();

    await playerController.getOverlayStats(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(playerService.getPlayerData).not.toHaveBeenCalled();
  });

  test('returns 400 for partial UUID (31 chars)', async () => {
    const req = makeReq('b897818f564847dfa3af3a2d07a123c'); // 31 chars
    const res = mockRes();

    await playerController.getOverlayStats(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
  });

  // ─── UUID Fast-Path: accepts valid epicIds ───────────────────────────────

  test('accepts a valid 32-char epicId and calls playerService (defaults to br)', async () => {
    playerService.getPlayerData.mockResolvedValue(MOCK_PLAYER_DATA);
    const req = makeReq(MOCK_UUID);
    const res = mockRes();

    await playerController.getOverlayStats(req, res);

    expect(playerService.getPlayerData).toHaveBeenCalledWith(
      MOCK_UUID, 'overlay', null, false, null, 'br'
    );
    expect(res.json).toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled(); // 200 implicit
  });

  test('forwards mode=reload to playerService', async () => {
    playerService.getPlayerData.mockResolvedValue(MOCK_PLAYER_DATA);
    const req = makeReq(MOCK_UUID, { mode: 'reload' });
    const res = mockRes();

    await playerController.getOverlayStats(req, res);

    expect(playerService.getPlayerData).toHaveBeenCalledWith(
      MOCK_UUID, 'overlay', null, false, null, 'reload'
    );
  });

  test('degrades unknown mode to "br" silently for overlay resilience', async () => {
    playerService.getPlayerData.mockResolvedValue(MOCK_PLAYER_DATA);
    const req = makeReq(MOCK_UUID, { mode: 'invalid_mode' });
    const res = mockRes();

    await playerController.getOverlayStats(req, res);

    expect(playerService.getPlayerData).toHaveBeenCalledWith(
      MOCK_UUID, 'overlay', null, false, null, 'br'
    );
  });

  test('returns 503 with hibernation flag when api.min is 0', async () => {
    adminService.getOverlayConfig.mockResolvedValue({
      ...MOCK_OVERLAY_CONFIG,
      api: { min: 0, max: 0, step: 0 }
    });
    const req = makeReq(MOCK_UUID);
    const res = mockRes();

    await playerController.getOverlayStats(req, res);

    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ hibernation: true })
    );
    expect(playerService.getPlayerData).not.toHaveBeenCalled();
  });
});

describe('PlayerController — getOverlayStats (Ownership Guard V6.2)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    adminService.getOverlayConfig.mockResolvedValue(MOCK_OVERLAY_CONFIG);
  });

  test('[ALLOW] admin can poll any epicId regardless of their own', async () => {
    const OTHER_UUID = 'aaaa818f564847dfa3af3a2d07a123cc';
    playerService.getPlayerData.mockResolvedValue(MOCK_PLAYER_DATA);
    const req = makeReq(OTHER_UUID, {}, { role: 'admin', epicId: MOCK_UUID });
    const res = mockRes();

    await playerController.getOverlayStats(req, res);

    expect(res.status).not.toHaveBeenCalledWith(403);
    expect(playerService.getPlayerData).toHaveBeenCalled();
  });

  test('[DENY] regular user gets 403 when epicId does not match their own', async () => {
    const OTHER_UUID = 'aaaa818f564847dfa3af3a2d07a123cc';
    const req = makeReq(OTHER_UUID, {}, { role: 'user', epicId: MOCK_UUID });
    const res = mockRes();

    await playerController.getOverlayStats(req, res);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(playerService.getPlayerData).not.toHaveBeenCalled();
  });

  test('[DENY] regular user with null epicId (account not configured) gets 403 contact_admin', async () => {
    const req = makeReq(MOCK_UUID, {}, { role: 'user', epicId: null });
    const res = mockRes();

    await playerController.getOverlayStats(req, res);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      error: 'Overlay not configured.',
      action: 'contact_admin'
    }));
  });

  test('[DENY] regular user with absent epicId (pre-V6.2 session) gets 403 relogin', async () => {
    // No epicId key in the user object simulates a pre-V6.2 JWT where the field was never included.
    const req = makeReq(MOCK_UUID, {}, { role: 'user' });
    const res = mockRes();

    await playerController.getOverlayStats(req, res);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      error: 'Session outdated.',
      action: 'relogin'
    }));
  });

  test('[ALLOW] regular user gets overlay when epicId matches their JWT and playerName is in allowedPlayers', async () => {
    playerService.getPlayerData.mockResolvedValue(MOCK_PLAYER_DATA);
    const req = makeReq(MOCK_UUID, {}, { role: 'user', epicId: MOCK_UUID, playerName: MOCK_USERNAME });
    const res = mockRes();

    await playerController.getOverlayStats(req, res);

    expect(res.status).not.toHaveBeenCalledWith(403);
    expect(playerService.getPlayerData).toHaveBeenCalled();
  });

  test('[DENY] regular user whose playerName is NOT in allowedPlayers gets 403 contact_admin', async () => {
    const req = makeReq(MOCK_UUID, {}, { role: 'user', epicId: MOCK_UUID, playerName: 'unlisted_player' });
    const res = mockRes();

    await playerController.getOverlayStats(req, res);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      error: 'Overlay not permitted.',
      action: 'contact_admin'
    }));
    expect(playerService.getPlayerData).not.toHaveBeenCalled();
  });

  test('[DENY] regular user in hibernatedPlayers gets hibernation response without calling playerService', async () => {
    adminService.getOverlayConfig.mockResolvedValue({
      ...MOCK_OVERLAY_CONFIG,
      hibernatedPlayers: [MOCK_USERNAME]
    });
    const req = makeReq(MOCK_UUID, {}, { role: 'user', epicId: MOCK_UUID, playerName: MOCK_USERNAME });
    const res = mockRes();

    await playerController.getOverlayStats(req, res);

    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      hibernation: true,
      status: 'hibernating'
    }));
    expect(playerService.getPlayerData).not.toHaveBeenCalled();
  });

  test('[ALLOW] admin is exempt from hibernatedPlayers check even when listed', async () => {
    playerService.getPlayerData.mockResolvedValue(MOCK_PLAYER_DATA);
    adminService.getOverlayConfig.mockResolvedValue({
      ...MOCK_OVERLAY_CONFIG,
      hibernatedPlayers: [MOCK_USERNAME]
    });
    const req = makeReq(MOCK_UUID, {}, { role: 'admin', epicId: MOCK_UUID, playerName: MOCK_USERNAME });
    const res = mockRes();

    await playerController.getOverlayStats(req, res);

    expect(playerService.getPlayerData).toHaveBeenCalled();
    expect(res.json).not.toHaveBeenCalledWith(expect.objectContaining({ hibernation: true }));
  });
});

describe('PlayerController — getSearchStats (epicId propagation)', () => {
  const makeSearchReq = (username, playerName = null) => ({
    params: { username },
    query:  {},
    headers: {},
    user:   { playerName: playerName || username }
  });

  beforeEach(() => {
    jest.clearAllMocks();
    adminService.getOverlayConfig.mockResolvedValue(MOCK_OVERLAY_CONFIG);
  });

  test('exposes epicId from _epicId and removes internal field from response', async () => {
    playerService.getPlayerData.mockResolvedValue({
      ...MOCK_PLAYER_DATA,
      _epicId: MOCK_UUID
    });
    const req = makeSearchReq(MOCK_USERNAME);
    const res = mockRes();

    await playerController.getSearchStats(req, res);

    const payload = res.json.mock.calls[0][0];
    expect(payload.epicId).toBe(MOCK_UUID);
    expect(payload._epicId).toBeUndefined();
  });

  test('sets isOwner=true when req.user.playerName matches searched username', async () => {
    playerService.getPlayerData.mockResolvedValue({ ...MOCK_PLAYER_DATA });
    const req = makeSearchReq(MOCK_USERNAME, MOCK_USERNAME);
    const res = mockRes();

    await playerController.getSearchStats(req, res);

    expect(res.json.mock.calls[0][0].isOwner).toBe(true);
  });

  test('sets isOwner=false when req.user.playerName does not match', async () => {
    playerService.getPlayerData.mockResolvedValue({ ...MOCK_PLAYER_DATA });
    const req = makeSearchReq(MOCK_USERNAME, 'different_player');
    const res = mockRes();

    await playerController.getSearchStats(req, res);

    expect(res.json.mock.calls[0][0].isOwner).toBe(false);
  });
});

describe('PlayerController — getSearchStats (trusted-caller source resolution)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    adminService.getOverlayConfig.mockResolvedValue(MOCK_OVERLAY_CONFIG);
    playerService.getPlayerData.mockResolvedValue({ ...MOCK_PLAYER_DATA });
  });

  test('[CRON] admin caller with ?source=cron forwards "cron" to playerService', async () => {
    const req = {
      params:  { username: MOCK_USERNAME },
      query:   { source: 'cron' },
      headers: {},
      user:    { role: 'admin', playerName: MOCK_USERNAME }
    };
    const res = mockRes();

    await playerController.getSearchStats(req, res);

    expect(playerService.getPlayerData).toHaveBeenCalledWith(
      MOCK_USERNAME, 'cron', null
    );
  });

  test('[SECURITY] regular user with ?source=cron is clamped to "lookup"', async () => {
    const req = {
      params:  { username: MOCK_USERNAME },
      query:   { source: 'cron' },
      headers: {},
      user:    { role: 'user', playerName: MOCK_USERNAME }
    };
    const res = mockRes();

    await playerController.getSearchStats(req, res);

    expect(playerService.getPlayerData).toHaveBeenCalledWith(
      MOCK_USERNAME, 'lookup', null
    );
  });

  test('[DEFAULT] admin caller without ?source defaults to "lookup"', async () => {
    const req = {
      params:  { username: MOCK_USERNAME },
      query:   {},
      headers: {},
      user:    { role: 'admin', playerName: MOCK_USERNAME }
    };
    const res = mockRes();

    await playerController.getSearchStats(req, res);

    expect(playerService.getPlayerData).toHaveBeenCalledWith(
      MOCK_USERNAME, 'lookup', null
    );
  });
});
