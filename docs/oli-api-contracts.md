# 🎯 Oli Tracker API — Contracts & Behavior (Confirmed)

> Last updated: November 1, 2026
> Status: Production evidence + direct dev communication

---

## 📡 Base URL

```text
https://olitracker.com/api
```

---

## Endpoints

### `GET /ranked/battle-royale`

Returns the top-100 Unreal/ranked leaderboard as a JSON array. No authentication required.

**Parameters:**

| Param | Status | Notes |
| --- | --- | --- |
| `page` | ✅ Whitelisted (May 2026) | 1-indexed. Returns 100 players per page. Default (no param) returns page 1 = top 100. Our pipeline fetches pages 1–5 sequentially to cover top 500. |

**Response shape:**

```json
[
  {
    "user_id": "826736bde70247dc83aebdf4488f8634",
    "username": "7VEN Emip",
    "rank": 1,
    "division": 21,
    "elo": 125973
  }
]
```

**Field reference:**

| Field | Type | Notes |
| --- | --- | --- |
| `user_id` | `string` | Epic Games UUID (32-char hex). Not consumed by our pipeline — leaderboard cache uses `username`/`rank`/`elo` only. |
| `username` | `string` | Display name. Mapped to `name` in the internal `leaderboardCache` shape. |
| `rank` | `number` | Leaderboard position (1-indexed). |
| `division` | `number` | Rank division ID (`0`–`2` Bronze I–III, `3`–`5` Silver I–III, `6`–`8` Gold I–III, `9`–`11` Platinum I–III, `12`–`14` Diamond I–III, `15`–`17` Elite I–III, `18`–`20` Champion I–III, `21` Unreal). Not consumed on leaderboard endpoint. |
| `elo` | `number` | Current ELO. |

> [!NOTE]
> **Internal cache shape** produced by `scrapeTopPlayers()`: `{ rank: number, name: string, elo: number }[]`.
> The `username → name` mapping is applied inside `scrapeTopPlayers()` in `services/dataResolver/index.js`.

---

### `GET /ranked/reload`

Returns the Ranked Reload Unreal/ranked leaderboard as a JSON array. Identical response shape to `/ranked/battle-royale`. No authentication required.

**Parameters:**

| Param | Status | Notes |
| --- | --- | --- |
| `page` | ✅ Whitelisted | 1-indexed. Returns 100 players per page. Fetched sequentially across pages 1–5 (top 500). |

---

### `GET /search?name=<username>`

Fetchs the epicId of the searched username.

**⚠️ Critical Limitations (confirmed by Oli dev):**

1. Does **NOT** query Epic Games servers — searches OliTracker's own DB.
2. Players who have **never been looked up on OliTracker** will not appear.
3. **Does NOT return ranked/ELO data.** Only returns basic identity fields.

**Response shape:**

```json
[
  {
    "id": "b897818f564847dfa3af3a2d07a123ca",
    "username": "nazctrl",
    "lifetime_wins": 5493
  }
]
```

**Returns:** `[]` (empty array) if player is unknown to OliTracker.

---

### `GET /stats/<epicId>`

Fetches **live ranked stats** for a player using their Epic Games UUID.

**⚠️ Critical Limitations:**

1. **Only accepts Epic Game UUIDs** (32-char hex). Passing a username returns `400`.
2. Forces a **live lookup** on Epic Games servers — data is always fresh.
3. The Epic API has "semi-harsh rate limits on display name lookups" (Oli dev quote). OliTracker routes `/stats` through Epic to avoid their own rate limit issues.

**Error if you pass a username:**

```json
{ "error": "invalid uuid, make sure it is 32 characters long (this endpoint only accepts epic account ids, not usernames)" }
```

**Response shape — full confirmed payload (April 2026):**

> [!NOTE]
> `match_history` returns at most **6 day buckets** (today + up to 5 previous days, UTC). This was confirmed after a Oli Tracker update in late 2026 — previously limited to 2 days. The **ELO Day Bridge** mechanism (see `docs/history-persistence-policy.md §6`) remains active for the oldest bucket whose prior state is still unknown.

```json
{
  "user_id": "b897818f564847dfa3af3a2d07a123ca",
  "cached_username": "nazctrl",
  "cached_avatar": "https://olitracker.com/cdn/avatars/b897818f564847dfa3af3a2d07a123ca-https___i.imgur.com_example.mp4",
  "ranked_stats": {
    "ranked-br-combined": {
      "division": 21,
      "promotion_progression": 100,
      "current_unreal_placement": 9,
      "peak_unreal_placement": 9,
      "elo": 34049
    }
  },
  "match_history": [
    {
      "date": "2026-04-17T00:00:00+00:00",
      "overall": { "wins": 8, "matches": 21, "top_3_5_10": 9, "top_6_12_25": 12, "kills": 153, "outlived": 1171, "time_played": 242 },
      "elo": {
        "ranked-br-combined": { "start": 34049, "end": 34526, "change": 477 }
      },
      "matches": [
        {
          "playlist_id": "playlist_nobuildbr_habanero_solo",
          "wins": 1,
          "matches": 3,
          "top_3_5_10": 1,
          "top_6_12_25": 2,
          "kills": 19,
          "outlived": 169,
          "time_played": 37,
          "last_modified": 1776396123,
          "ranked_data": {
            "ranking_id": "ranked-br-combined",
            "division": 21,
            "promotion_progression": 100,
            "unreal_placement": 9,
            "elo": 34049
          }
        }
      ]
    }
  ]
}
```

**Bucket-level field reference (per day):**

| Field | Type | Semantics |
| --- | --- | --- |
| `date` | `string` | ISO 8601 UTC date for this day bucket |
| `overall` | `object` | Daily aggregate across **all** game modes (wins, matches, kills, etc.) |
| `elo['ranked-br-combined'].start` | `number\|null` | ELO at the **start** of the day. `null` when Oli can't determine the opening value (e.g. first match of the day had its ELO zeroed by an API anomaly). |
| `elo['ranked-br-combined'].end` | `number\|null` | ELO at the **end** of the day (last recorded match). |
| `elo['ranked-br-combined'].change` | `number\|null` | **Net ELO change for the day.** `null` when the API cannot compute a reliable delta (typically when `start` is null). See corruption handling below. |
| `matches` | `array` | Individual or grouped session blocks (see match-level table below) |

> [!WARNING]
> **Known Oli API bug — `change` field underestimates NET ELO by one match delta.**
> The `start` value is set to the ELO **after the first match of the day**, not the ELO before it. The delta of the first match is therefore silently dropped from `change`. Confirmed on `2026-04-19` with epicId `723072f09c8e492288d821df4007e04c`: `start=74599` (post–match 1), `end=77226`, `change=2627` — but the correct NET ELO, summing all 28 match deltas, is `+2766` (+139 difference = exactly the first match delta). **We do NOT use `change` as the NET ELO source.** `scraperTransformer` always derives `netChange` by summing per-match ELO deltas.
> [!NOTE]
> When `change` is `null`, the API explicitly signals the day's NET ELO **cannot be reliably computed** — typically because `start` is also `null` (season day-1 case). In this case `apiNetChange` is set to `null` in the adapter, `scraperTransformer` propagates `netIsApiCorrupted: true` on the day object, and `apiNetStart`/`apiNetEnd` are extracted from `elo['ranked-br-combined'].start` and `.end`. **Default (cron):** `playerStatsService.applyDayUpdate` skips writing this day to the persistent history, preventing a false spike. **Admin exception (`source=force-cron`):** the guard is bypassed and `gain = apiNetEnd - (apiNetStart ?? 0)` is used — on season day-1 (`start: null`), this correctly captures the player's full day-1 ELO gain. The day is still rendered in the UI using the math fallback in all cases.

**Match-level field reference (per `matches[]` entry):**

| Field | Type | Semantics |
| --- | --- | --- |
| `playlist_id` | `string` | Mode encoded at suffix: `..._solo`, `..._duo`, `..._squad`, `..._trio` |
| `wins` | `number` | Victory Royales in this session block |
| `matches` | `number` | Total matches grouped (1 = individual match) |
| `top_3_5_10` | `number` | **Cumulative** finishes in top 3/5/10 — **includes wins** |
| `top_6_12_25` | `number` | **Cumulative** finishes in top 6/12/25 — **includes top_3_5_10** |
| `kills` | `number` | Total kills in the block |
| `outlived` | `number` | Total players outlived |
| `last_modified` | `number` | Unix timestamp — used for NEWEST-FIRST sorting |
| `ranked_data.elo` | `number\|null` | Absolute ELO **after** this block. `null` on the first match of a day when the API anomaly zeroed the opening snapshot — this is the root cause of `start: null` at the bucket level. |

> [!IMPORTANT]
> **There is NO `team_placement` field.** Placement must be inferred from `wins`, `top_3_5_10`, and `top_6_12_25`.

### Match Type Inference Rule (`resolveMatchType` in `apiAdapter.js`)

The fields are **cumulative** (inclusive): `wins ≤ top_3_5_10 ≤ top_6_12_25 ≤ matches`.
To avoid double-counting, **exclusive** per-category counts are derived:

```text
victories = wins
top10     = top_3_5_10 - wins          ← top 10 but NOT a win
top25     = top_6_12_25 - top_3_5_10  ← top 25 but NOT top 10
defeats   = matches - top_6_12_25
```

**Single match** (`matches === 1`) — straight hierarchy check:

| Condition | Type string |
| --- | --- |
| `wins >= 1` | `"Victory (Solos)"` |
| `top_3_5_10 >= 1` (wins=0) | `"Top 10 (Solos)"` |
| `top_6_12_25 >= 1` (top_3_5_10=0) | `"Top 25 (Solos)"` |
| all zeros | `"Defeat (Solos)"` |

**Grouped block** (`matches > 1`) — non-zero segments joined by ` · `:

| Example payload | Type string |
| --- | --- |
| `wins=1, top310=1, top625=1, matches=1` | `"Victory (Solos)"` |
| `wins=2, top310=2, top625=2, matches=3` | `"2 Wins · 1 Defeat (Solos)"` |
| `wins=0, top310=1, top625=1, matches=3` | `"1 Top 10 · 2 Defeats (Solos)"` |
| `wins=1, top310=2, top625=2, matches=2` | `"1 Win · 1 Top 10 (Solos)"` |
| `wins=0, top310=0, top625=1, matches=2` | `"1 Top 25 · 1 Defeat (Solos)"` |

Mode label is extracted from `playlist_id` suffix: `solo→Solos`, `duo→Duos`, `squad→Squads`, `trio→Trios`. Defaults to `Solos`.

---

## 🔄 Two-Step ID Resolution Flow (Our Strategy)

Because `/stats` requires an `epicId` and `/search` doesn't return ELO data, **we are forced into a two-step flow** for any player without a cached ID:

```text
Step 1: GET /search?name=<username>   → returns epicId
Step 2: GET /stats/<epicId>           → returns ranked stats
```

### Optimization: epicId Persistence

To avoid hitting `/search` on every request (costly, slower, consumes Oli's rate limit):

- **Registered players:** `epicId` is resolved once at account creation via `fetchAndPersistEpicId()` and stored in `auth:users[username].epicId` **and** in the global dictionary.
- **Anonymous players:** `epicId` is resolved on first lookup and **IS** now persisted in the global Redis Hash map (`tracker:epicid:map`) for all future lookups.

The `_getPersistedEpicId()` function in `scraper/index.js` delegates to `UserService.getEpicIdByPlayerName()` which reads from `auth:users`. If not found (anonymous player), `fetchEpicId()` in `apiResolver.js` checks the global `tracker:epicid:map` hash before hitting the Oli Search API.

**Resolution Hardening (V6.1):**

- `_getFromMap`: cached values are validated as 32-char hex UUIDs before use — stale/malformed cache entries are discarded and force a fresh API resolution.
- `fetchEpicId`: after receiving `data[0]` from Oli, the returned `username` is compared case-insensitively to the queried name — fuzzy matches from Oli's search ranking are rejected with a 404.
- `persistEpicId`: users with `skipEpicId: true` in `auth:users` are permanently excluded from epicId persistence (test accounts, service accounts).

---

## 🚨 Known Edge Cases

| Scenario | Behavior | Status |
| --- | --- | --- |
| Player never looked up on OliTracker | `/search` returns `[]` → system falls back to HTML scraper | ✅ Handled |
| Oli API returns 429 (rate limited) | System silently falls back to HTML scraper | ✅ Handled |
| Oli API returns 5xx | System silently falls back to HTML scraper | ✅ Handled |
| Player changes Epic username | `/search` may not find new name until OliTracker re-indexes them | ⚠️ Known gap |
| Registered players without epicId (pre-migration) | Must run `POST /api/admin/seed-epic-ids` once via Admin Dashboard | ✅ Now has button |
| epicId not found in our DB for anon players | Hits `/search` once, then permanently cached in `tracker:epicid:map` Redis Hash | ✅ Implemented |
| Overlay link using legacy username | Backend returns `400` with message to update the link | ✅ Enforced |
| Overlay polling with epicId | UUID Fast-Path: Zero Redis reads, goes directly to Oli Stats API | ✅ Implemented |
| Oli returns fuzzy name match (different player) | Exact name comparison rejects result with 404 — no false epicId seeded | ✅ Hardened V6.1 |
| Stale/wrong value in `tracker:epicid:map` | UUID format check discards it — forces fresh Oli API resolution | ✅ Hardened V6.1 |
| Test/service account seeded with real epicId | `skipEpicId: true` flag blocks persistence at both seed and account creation | ✅ Hardened V6.1 |
| `match_history` returns `division: 17` for Unreal after Fortnite update | `DIVISION_MAP` maps `0`–`21` (`15`–`17` Elite I–III, `18`–`20` Champion I–III, `21` Unreal) while `getRankString` still accepts legacy `17` when `unreal_placement != null`. | ✅ Fallback active |
| `elo.change` underestimates NET ELO by the first match delta | `start` is set to ELO *after* match 1, not before — first match delta is lost. Per-match sum is always used instead. Bug reported to Oli on 2026-04-19. | ✅ Mitigated (math fallback) |

---

## 🏗️ Fallback Strategy (Two-Path Architecture)

```text
Request for "chavinho"
  ↓
_getPersistedEpicId("chavinho")
  ↓ found?                    ↓ not found?
  |                            |
  |                     GET /search?name=chavinho
  |                            ↓ 404 or []?
  |                            → HTML Scraper fallback
  |                            ↓ found?
  |                     epicId resolved (ephemeral)
  ↓
GET /stats/<epicId>
  ↓ 429/5xx?           ↓ success?
  |                     → Return data
  → HTML Scraper fallback
```

---

## 📝 Dev Communication Reference

> *"The API currently does not support searching by name because Epic has semi-harsh rate limits on display name lookups which would affect my website at its scale. You could always use the unofficial endpoint that the search bar uses which is `/api/search?name=` but the issue with this is that it searches internally in the database, meaning that profiles that have never been looked up on OliTracker won't show up."*
>
> — Oli Tracker Developer

---

## ⚠️ Known API Quirks

### `ranked_stats.elo` returns `null` for players outside ~top 1000

**Confirmed:** 2026-06-10

The Oli API appears to only persist `ranked_stats['ranked-br-combined'].elo` (and its derived `ranked_stats.current_unreal_placement` / `unreal_placement`) for players within approximately the top 1000. Players ranked lower receive `elo: null` (and sometimes `current_unreal_placement: null`) even when their match history is valid.

**Behavior observed:**

| Player rank | `ranked_stats.elo` | `ranked_stats.current_unreal_placement` |
| --- | --- | --- |
| ≤ ~1000 | Populated after first Oli profile visit | Populated |
| > ~1000 | `null` | Present (rank still returned) |
| Any — first visit (cold profile) | `null` | `null` — becomes populated after Oli indexes the page |

**Impact on our pipeline:**

- `headerElo` and `headerRank` both derive from `ranked_stats`. When `elo = null`, `headerElo = null`.
- `playerEloForEnrichment` chain (`lbPlayerElo || resolvedHeaderElo || lbEloFallback || currentElo`) collapses to `0` when the player is outside top 500 (not in LB cache) AND `headerElo = null`.
- `getNextRankInfo`/`getLeadRankInfo` guard `playerElo > 0` blocks computation → Next/Threat chips are not rendered. This is correct behavior — showing a chip with ELO = 0 would produce a corrupt diff.
- **Resolution after first Oli visit:** Once a user's profile is visited on Oli Tracker, the API indexes the snapshot and subsequent requests return the correct ELO. The chip appears on the next tracker fetch.
- **Overlay display fallback:** `ranked_stats['ranked-br-combined'].promotion_progression` (0-100) is still populated when `elo` is `null`. `apiAdapter` exposes it as `promotionProgression` and the overlay renders it as `50%` in place of `0 ELO` when no ELO exists anywhere. See [Overlay](features/overlay.md#promotion-progression-fallback-all-layouts).

**Mitigation (accepted — no fix possible for the ELO value itself):** This is a server-side constraint of the Oli API. The real ELO cannot be recovered client-side; the overlay only substitutes the display value with the promotion progression.
