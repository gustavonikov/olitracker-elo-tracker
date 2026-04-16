# 🎯 Oli Tracker API — Contracts & Behavior (Confirmed)

> Last updated: April 12, 2026  
> Status: Production evidence + direct dev communication

---

## 📡 Base URL

```
https://olitracker.com/api
```

---

## Endpoints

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

**Response shape (partial):**
```json
{
  "user_id": "b897818f564847dfa3af3a2d07a123ca",
  "cached_username": "nazctrl",
  "cached_avatar": "https://olitracker.com/cdn/...",
  "ranked_stats": { ... },
  "match_history": [ ... ]
}
```

---

## 🔄 Two-Step ID Resolution Flow (Our Strategy)

Because `/stats` requires an `epicId` and `/search` doesn't return ELO data, **we are forced into a two-step flow** for any player without a cached ID:

```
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
|---|---|---|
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
| `match_history` returns `division: 17` for Unreal after Fortnite update | `DIVISION_MAP` + `getRankString` accept both `17` (legacy) and `21` (current). Remove `17` once Oli fully migrates `match_history`. | ✅ Fallback active |


---

## 🏗️ Fallback Strategy (Two-Path Architecture)

```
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
