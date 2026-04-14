# 🚀 API Reference (V6.0 — Oli API Edition)

The Nikov Tracker backend is a resilient, API-first ELO data proxy. All routes require JWT authentication. Legacy HMAC `?key=` authentication has been removed.

> **Auth:** All private endpoints verify identity via:
> 1. `Authorization: Bearer <jwt>` header
> 2. `token` cookie (browser sessions — automatic)
> 3. `?token=<jwt>` query param (OBS Browser Sources)

---

## 🔒 Private Endpoints (requireAuth)

### `GET /api/overlay/:id`
**Overlay endpoint.** Serves rate-controlled ELO data with two-valve concurrency management. Designed for polling from OBS/TikTok browser sources.

**URL Params:**
- `:id` — Epic Games UUID (32-char hex). **Usernames are rejected with `400`** to protect the Redis quota. Get the correct link from the Dashboard.

**Query Params:**
- `token` — JWT from the overlay URL (e.g., `?token=...&platform=twitch`).
- `previousElo` — Last known ELO (used for cache optimization and delta detection).
- `platform` — `twitch` | `tiktok` | `other` (for concurrency tracking).
- `trigger` — Event identifier (see [Events & Triggers](events.md)).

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
Triggered by Vercel Cron to sync the Redis leaderboard cache.

### `GET /api/admin/sync-active-list`
Returns the automated sync list (tracked players) for GitHub Actions to consume.

### `GET /api/admin/ghost-pulse`
**Ghost Protocol Heartbeat.** Proactively pulses all players in the `tracked_players` list with a random jitter (25s–45s) to maintain activity and prevent session grouping on the Oli Tracker.

**Query Params:**
- `key` — Master Admin Secret (if not passing header).
- `source` — `'cron'` (default) | `'admin'` (for manual logs).

**Response:**
- `202 Accepted` — Pulse sequence initiated in background.
