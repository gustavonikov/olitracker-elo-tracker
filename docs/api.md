# 🚀 API Reference (V6.0 — Oli API Edition)

The Nikov Tracker backend is a resilient, API-first ELO data proxy. All routes require JWT authentication. Legacy HMAC `?key=` authentication has been removed.

> **Auth:** All private endpoints verify identity via:
>
> 1. `Authorization: Bearer <jwt>` header
> 2. `token` cookie (browser sessions — automatic)
> 3. `?token=<jwt>` query param (OBS Browser Sources)

---

## 🔐 Auth Endpoints

### `POST /api/auth/login`

Validates credentials and issues a JWT session cookie.

**Body:**

```json
{ "username": "nikov", "password": "..." }
```

**Response `200`:**

```json
{
  "message": "Login successful",
  "user": {
    "username": "nikov",
    "displayUsername": "Nikov",
    "role": "admin",
    "playerName": "Nikov 暁",
    "epicId": "b897818...",
    "hasOverlayPermission": true
  }
}
```

> `displayUsername` — Original-casing version of the username preserved at account creation (V5.4+). Use this for all UI display. Falls back gracefully to `undefined` for legacy accounts created before V5.4.

Sets `token` cookie (httpOnly, sameSite: strict) for browser sessions. JWT also issued for overlay use.

---

### `GET /api/auth/me`

Returns current session identity. Performs a live Redis read to return fresh `playerName` and `epicId` (not JWT-cached values).

**Response `200`:**

```json
{
  "user": {
    "username": "nikov",
    "displayUsername": "Nikov",
    "role": "admin",
    "playerName": "Nikov 暁",
    "epicId": "b897818...",
    "hasOverlayPermission": true
  },
  "token": "<jwt>"
}
```

> `displayUsername` fallback chain: `freshUser.displayUsername` → `req.user.displayUsername` (JWT-cached) → `username` (lowercase key).
> `token` is exposed here for overlay URL generation by the frontend.

---

## 🔒 Private Endpoints (requireAuth)

### `GET /api/overlay/:id`

**Overlay endpoint.** Serves rate-controlled ELO data with two-valve concurrency management. Designed for polling from OBS/TikTok browser sources.

**URL Params:**

- `:id` — Epic Games UUID (32-char hex). **Usernames are rejected with `400`** to protect the Redis quota. Get the correct link from the Dashboard.

**Query Params:**

- `token` — JWT from the overlay URL (e.g., `?token=...&platform=twitch`).
- `previousElo` — Last known ELO (used for cache optimization and delta detection).
- `platform` — `twitch` | `tiktok` | `youtube` | `other` (for concurrency tracking).
- `trigger` — Event identifier (see [Events & Triggers](events.md)).
- `simplified` — `1` when the active layout is `simplified-h` or `simplified-v` (auto-appended by `overlay.js`). Switches match detection to compare `headerElo` (real-time snapshot) instead of `days[0].currentElo` (match history). See [Match Detection Engine](features/overlay.md#match-detection-engine--layout-aware-v43).

**Response:**

- `days`, `progression`, `nextRank`, `leadRank` — Standard ELO data.
- `overlayConfig.min`, `overlayConfig.max` — Active valve interval in ms (selected by strategy: API or Scraper).
- `overlayConfig.forceNextPoll` — Optional server-controlled next interval override.
- `isOwner`, `isWhitelisted` — Access flags.

---

### `GET /api/search/:username`

**Web search endpoint.** Returns full ELO data including seasonal stats for authenticated dashboard users.

**URL Params:**

- `:username` — Epic Games username.

**Query Params:**

- `trigger` — Event identifier (see [Events & Triggers](events.md)).
- `tracked` — `'true'` | `'false'` localStorage hint (avoids Redis tax for untracked players).

**Response:**

- `days`, `progression`, `nextRank`, `leadRank` — Standard ELO data.
- `seasonal` — Persistent stats (Peak ELO, Avg Gain, 30d History, isTracked).
- `isOwner`, `isWhitelisted` — Access flags for UI gating.

---

### `GET /api/top-players`

Provides search suggestions from the global Unreal leaderboard cache.

**Returns:** `Array<string>` of top 100 usernames.

---

## 🛡️ Admin Endpoints (requireAdminKey)

### `GET /api/admin/stats`

Live telemetry and health dashboard data.

### `POST /api/admin/update-config`

Updates the Two-Valve dynamic control system without a server restart.

**Body:**

```json
{
  "apiMin": 8,
  "apiMax": 30,
  "apiStep": 0.3,
  "scraperMin": 30,
  "scraperMax": 110,
  "scraperStep": 0.3,
  "allowed": "player1, player2",
  "key": "<admin_key>"
}
```

> All `min`/`max` values are in **seconds** — converted to ms server-side.

### `POST /api/admin/seed-epic-ids`

One-shot, idempotent epicId seeder. Resolves and persists Oli Tracker `epicId` for all registered users who are missing one. Safe to run multiple times (skips users that already have an epicId).

**Returns:** `{ "success": true, "seeded": [...], "skipped": [...], "failed": [...] }`

### `GET /api/admin/refresh-leaderboard`

Triggered by Vercel Cron or cron-org to sync the Redis leaderboard cache.
Query parameters:
- `mode` (optional): `br` (default) or `reload`. Unknown values return HTTP 400.
- `source` (optional): `cron` (default) or `admin`.
- `key` (required if not using Bearer): Admin master key.

### `GET /api/admin/tracked-players`

Returns the automated tracked player list for GitHub Actions to consume.

### `POST /api/admin/archive-season`

Closes the current season by atomically renaming all active `player:stats:{username}` keys to `player:stats:{suffix}:{username}`, then initializes fresh empty stat profiles for every tracked player. Triggered via the **Roll Season** action in the Admin Dashboard.

**Body:**

```json
{ "suffix": "c7s2" }
```

> `suffix` — Season identifier slug. Lowercase, letters, numbers, and hyphens only. Must be unique across all archived seasons.

**Response `200`:**

```json
{ "status": "Success", "suffix": "c7s2", "archived": 28, "initialized": 28 }
```

**Errors:**

- `400` — Suffix missing from body.
- `409` — A season with that suffix already exists (duplicate check via full Redis SCAN).
- `500` — Unexpected server error (partial archive state possible — check Redis manually).
