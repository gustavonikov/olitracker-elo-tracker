# Feature: Ranked Reload Mode

Status: **Delivered (Backend + Overlay Frontend)** (2026-10-27). Unblocked by discovery of `/api/ranked/reload`.

Let users switch between **Ranked Battle Royale** (default) and **Ranked Reload** while reusing the same pipeline and UI. No duplicated code.

---

## 1. Key Findings

| Finding | Impact |
| --- | --- |
| The `/api/stats/{epicId}` payload contains Reload data (`ranked_stats`, `bucket.elo`, `match.ranked_data`) | Zero extra API calls, zero extra scrape risk |
| Mode registry (`config/rankedModes.js`) centralizes `rankingId`, `snapshotKey`, `lbApiUrl`, `lbKvKey` | Mode is a single parameter across adapter and services |
| Reload `playlist_id` changes (`playlist_habanero_*`) but `ranking_id` is stable (`ranked-blastberry-combined`) | Filter by `ranking_id`, never by `playlist_id` |
| Overlay skips `player:stats` reads/writes (`isOverlay` guards in `services/playerService.js` → `getPlayerData`) | Overlay-only scope needs no new Redis player history persistence |
| Oli exposes `/api/ranked/reload` (supports `?page=` up to 500+) | Leaderboard available; parity with BR leaderboard |
| `ranked_stats` snapshot key is `ranked_blastberry_build` | Verified on live payloads (2026-10-27). No `nobuild` snapshot exists |

---

## 2. Implementation State

### 2.1 Backend (Delivered)

- Mode registry in `config/rankedModes.js` (`br`, `reload`).
- `dataResolver.scrapeTopPlayers(source, mode)` fetches from `https://olitracker.com/api/ranked/reload?page=N`.
- `leaderboardService.forMode(mode)` factory manages isolated cache, KV persistence (`leaderboard:reload`), and cold-start guards.
- Cron endpoint: `GET /api/admin/refresh-leaderboard?mode=reload&source=cron&key=...`.
- `apiAdapter.adaptToDayBuckets(payload, url, mode)` filters by `rankingId` and reads `snapshotKey`.
- `playerService.getPlayerData(..., mode)` features isolated cache (`${user}:reload`), overlay-only guard, and Reload LB ELO fallback/enrichment.
- `controllers/playerController.js` normalizes `?mode=` in `getOverlayStats` (degrades unknown values to `br`).

### 2.2 Frontend Overlay (Delivered)

- `public/js/overlay.js`: reads `&mode=` from URL and forwards to `/api/overlay/:id?mode=reload`.
- Namespaced `SESSION_ELO_KEY`: `overlay_session_start_elo_reload` for Reload; legacy `overlay_session_start_elo` for BR.
- Namespaced client cache: `StorageService.getCache(`${epicId}:reload`)` prevents cross-mode collision.
- Namespaced UI cache: `overlay_last_valid_state_reload_${username}` prevents cross-mode UI freezes.
- Dashboard Link Generator (`public/index.html` + `public/css/components.css`): segmented toggle (`Ranked BR` / `Ranked Reload`) in overlay preview header with real-time preview updating and parameter injection into Browser Source URLs.
- Test Coverage (`tests/frontend/overlay.test.js`): 4 dedicated test cases for URL forwarding, mode isolation, and cache namespacing (all 62 tests passing).

### 2.3 Persistence (only for full-site scope)

- Key collision: `player:stats:reload:{user}` matches the archived-season pattern `player:stats:{suffix}:{user}` → would be treated as a season by `archiveSeason`, `migratePlayerData`, `deletePlayerData`.
- Upstash 500k commands/month: cron writes would roughly double for players active in both modes.

---

## 3. Scope Options

| Scope | Redis | LB dependency | Effort |
| --- | --- | --- | --- |
| **A. Overlay-only, LB bypass** | None new | Chips + LB fallback disabled in Reload | Low-Medium |
| **B. Full site live (Today/Overlay)** | None new | Same as A; Season/Compare disabled in Reload | Medium |
| **C. Full site + history** | New key namespace | Same as A | Medium-High |
| **D. Any of the above + Reload LB** | New LB cache + cron | Requires Oli endpoint or own ranking | Blocked |

---

## 4. Implementation Plan (Scope A, recommended starting point)

### 4.1 Backend

1. **Mode config** in `apiAdapter.js`:

   ```js
   const RANKED_MODES = {
     br:     { rankingId: 'ranked-br-combined',         snapshotKey: 'ranked-br-combined' },
     reload: { rankingId: 'ranked-blastberry-combined', snapshotKey: 'ranked_blastberry_build' } // verify §2.2
   };
   ```

2. `adaptToDayBuckets(payload, url, mode = 'br')` — replace the 3 hardcoded references.
3. Thread `mode` through `dataResolver.fetchPlayerData` → `playerService.getPlayerData`.
4. **Input validation** in the controller: whitelist `['br', 'reload']`, default `br` (backward compat for existing OBS URLs).
5. **Cache isolation**: `cacheKey = ${username}:${mode}` for `searchCache` and `activeScrapePromises`. Without this, BR and Reload overlays of the same player cross-contaminate.
6. **LB bypass**: skip `leaderboardService` calls when `mode === 'reload'` (no chips, no LB ELO fallback).
7. Optional optimization: cache the raw payload per user so BR + Reload overlays share one Oli fetch (Rate Gate friendly).

### 4.2 Frontend

1. `public/js/overlay.js`: read `&mode=` from the URL and forward it to the API.
2. Namespace the `sessionStartElo` localStorage key by mode.
3. Hide Next/Threat chips gracefully when absent (verify current null handling).
4. Overlay tab (link generator): BR / Reload segmented toggle that appends `&mode=reload`.

### 4.3 Tests

- Adapter: Reload payload fixture → correct filtering, rank, ELO, `apiNet*`.
- Adapter: default `br` unchanged (regression).
- playerService: cache isolation per mode; LB bypass in Reload.
- Controller: invalid `mode` rejected/defaulted.

### 4.4 Docs

- [oli-api-contracts.md](../oli-api-contracts.md): Reload keys (§2.2).
- [overlay.md](./overlay.md): `mode` param + LB limitation.
- [caching.md](../caching.md): new cache key shape.

---

## 5. Future Scopes

### 5.1 Scope B (site live)

- Global segmented toggle (BR / Reload) near the Today/Season/Compare/Overlay tabs — **not** in the user menu (hidden, unavailable to guests).
- Persist choice in `localStorage`; optional account preference later.
- Season/Compare show a "BR only" notice in Reload mode.

### 5.2 Scope C (history)

- Use a non-colliding prefix, e.g. `player:stats-reload:{user}`.
- Update `archiveSeason`, `migratePlayerData`, `deletePlayerData` to handle both namespaces.
- Write Reload only when the day has Reload matches; pipeline with BR writes.
- Update [redis-audit.md](../redis-audit.md) and [history-persistence-policy.md](../history-persistence-policy.md).

### 5.3 Scope D (Reload leaderboard)

Options when/if feasible:

- Oli adds a Reload endpoint → mirror the BR LB cron.
- Self-built ranking from tracked players only (partial, not global — label accordingly).

---

## 6. Pre-Start Checklist

- [ ] Capture a real payload with full `ranked_stats` from a Reload player.
- [ ] Resolve §2.2 key mapping.
- [ ] Confirm Scope (A recommended).
- [ ] Re-check Oli for a Reload leaderboard endpoint.
