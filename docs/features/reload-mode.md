# Feature (Planned): Ranked Reload Mode

Status: **Planned — Parked** (2026-10-15). Blocked by the lack of a Reload leaderboard endpoint on Oli Tracker.

Let users switch between **Ranked Battle Royale** (current) and **Ranked Reload** while reusing the same pipeline and UI. No duplicated code.

---

## 1. Key Findings

| Finding | Impact |
| --- | --- |
| The `/api/stats/{epicId}` payload already contains Reload data (`ranked_stats`, `bucket.elo`, `match.ranked_data`) | Zero extra API calls, zero extra scrape risk |
| `'ranked-br-combined'` is hardcoded **only** in `services/dataResolver/apiAdapter.js` (`adaptToDayBuckets`: snapshot, match filter, `bucket.elo`) | Mode is a single adapter parameter; downstream is mode-agnostic |
| Reload `playlist_id` changes (`playlist_habanero_*`) but `ranking_id` is stable (`ranked-blastberry-combined`) | Filter by `ranking_id`, never by `playlist_id` |
| Overlay skips `player:stats` reads/writes (`isOverlay` guards in `services/playerService.js` → `getPlayerData`) | Overlay-only scope needs no new Redis persistence |
| Oli exposes only `/api/ranked/battle-royale` — **no Reload leaderboard** | **Blocker** for LB-dependent features (see §2.1) |

---

## 2. Current Limitations

### 2.1 No Reload leaderboard (blocker)

`leaderboardService` (BR-only cache) feeds:

- `getRankByName` / `getEloByRank` → **Next Rank / Threat chips** (`playerService.getPlayerData`, LB ELO Enrichment block).
- **LB ELO fallback** when `ranked_stats.elo` is null/0 (known Oli behavior, May 2026).
- **Global Rankings** page.

In Reload mode these would return **wrong BR data** — must be bypassed, not reused.

### 2.2 Snapshot key inconsistency (unverified)

| Location | Key observed |
| --- | --- |
| `ranked_stats` | `ranked_blastberry_build` (underscores, `build`) |
| `bucket.elo` | `ranked-blastberry-combined` |
| `match.ranked_data.ranking_id` | `ranked-blastberry-combined` |

Open questions: is there a separate `ranked_blastberry_nobuild` snapshot? Which one maps to the `combined` ranking? Confirm with a real payload and document in [oli-api-contracts.md](../oli-api-contracts.md).

### 2.3 ELO outside top ~1000

Oli only computes ELO for ~top 1000. Without the LB fallback, Reload players outside that range rely solely on `promotion_progression` (already supported by the overlay).

### 2.4 Persistence (only for full-site scope)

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
