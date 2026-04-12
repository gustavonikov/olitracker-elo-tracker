> **⚠️ LEGACY ARCHIVE:** This document describes the deprecated `/api/elo/:username` endpoint
> with HMAC signature auth (`?key=`). Superseded by `/api/overlay/` and `/api/search/`.
> Preserved for rollback reference only. See `docs/api.md` for current spec.

---

# 🚀 API Reference (V5.x Legacy — Pre Oli API Migration)

The Nikov Tracker backend serves as a high-security proxy for ELO data.

---

## 🔓 Public Endpoints

### `GET /api/elo/:username`
The main data pipeline for ELO progression.

**Parameters:**
- `:username` (URL): The Epic Games username to track.
- `source` (Query): The origin of the request (`web`, `overlay`, `compare`, `admin`).
- `key` (Query): **Required** if `source=overlay`. Must match the HMAC signature.
- `trigger` (Query): Identifies the event (see [Events & Triggers](events.md)).

- `days`: Array of session objects (Net Gain, Wins/WR, Kills, Match Detail).
- `progression`: Time-series data for Chart.js.
- `nextRank` & `leadRank`: Predictive ELO milestones.
- `seasonal`: Persistent stats (Peak, Avg Gain, 30d History). **Note:** Returned as `null` if `source=overlay` for performance and privacy.

---

### `GET /api/top-players`
Provides search suggestions from the global Unreal leaderboard.

**Returns:** `Array<string>` of the current Top 100 usernames.

---

### `GET /api/tracking/status`
Check if a player's seasonal radar is currently active.

**Parameters:**
- `name` (Query): Epic Games username.

**Returns:** `{ "name": "...", "tracked": boolean }`

---

### `POST /api/tracking/activate`
Activate the permanent (30-day lease) radar for a player.

**Body:**
- `name` (String): Epic Games username.

**Returns:** `{ "success": true, "name": "...", "tracked": true }`

---

## 🛡️ Admin & System Endpoints
Requires authentication via the `x-master-key` header (linked to `ADMIN_SECRET`).

### `GET /api/admin/stats`
Retrieves live telemetry and health data.
- **Metric Scope**: Hits by source, Scraper error rates, Circuit Breaker status.

### `POST /api/admin/update-config`
Updates the "Dynamic Valve" (polling intervals) without a server restart.
- **Body**: `{ "overlay": { "minRefresh": 50000, ... } }`

### `GET /api/admin/refresh-leaderboard`
Triggered by **Vercel Cron** to sync the Redis (KV) cache.
- **Action**: Scrapes the top 1,000 players and persists them to Redis.
