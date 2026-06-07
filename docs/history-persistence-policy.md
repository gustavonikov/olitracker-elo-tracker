# History Persistence Policy — `playerStatsService.js`

Documents the behavioral contracts of `applyDayUpdate` that are invisible to static analysis.
These are design decisions, not bugs — changing them without reading this doc will introduce regressions.

## 1. Skip Rules (shouldSkipUpdate)

The function silently returns `false` (no-op) for the following label values:

| Label | Reason |
| --- | --- |
| `'Today'` | Day is still in progress. Persisting intraday data would freeze partial stats. The full day is captured on the next sync after midnight. |
| `'Yesterday'` | Processed normally — converted to absolute date before write. |
| `'Live Session'` | Legacy scraper label for an active session (pre-API architecture). Kept for backward compat. |
| `matches === 0` | No ranked activity. Nothing meaningful to persist. |

> All other labels (absolute dates like `'April 16'`) are processed normally.

## 2. Relative → Absolute Normalization

`'Yesterday'` is normalized to an absolute locale date **before** writing to Redis:

```js
d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' })
// → "April 15"
```

**Rationale:** A relative label read 48h later or in a different timezone would be wrong. Only absolute context-free dates are stored. This follows the **Persistence Boundary** principle.

## 3. Idempotency (Safe to Reprocess)

`applyDayUpdate` is idempotent by design:

- If the date entry **already exists** in history → updates `gain`, `matches`, `wins`, `rank` in-place. No duplicate created.
- If all fields are **identical** → `changed = false`, Redis write is skipped (dirty check).
- If the date entry **doesn't exist** → new entry prepended via `unshift`.

This means the cron can safely reprocess the same player multiple times per day without corruption.

## 4. Backward Compatibility (Legacy Entries)

Entries persisted before the Win Rate feature (prior to April 2026) have `wins: undefined` and `rank: undefined`.

These are normalized to `null` during dirty checks:

```js
const existingWins = existing.wins ?? null;
const existingRank = existing.rank ?? null;
```

**Impact on UI:** Legacy entries with `wins: null` are excluded from `avgWinPct` and `peakWinRate` calculations. The UI displays `N/A` for these metrics until enough new data is collected.

## 5. Peak Recalculation Strategy

Both `peak` (ELO) and `peakWinRate` are **fully recalculated from history on every change** via a full scan — they are never incrementally updated.

**Rationale:** Prevents the peak from reflecting intraday highs that were subsequently lost before day-close. The final daily gain stored in history always matches the peak displayed in the UI.

### `peakWinRate` Ranking Algorithm

`peakWinRate` is ranked by **Wilson Score lower bound** (z = 1.96, 95% confidence), not raw win%.

```js
wilsonScore = (winPct + zScoreSquared / (2 * matchCount) - zScore * sqrt(winPct * (1 - winPct) / matchCount + zScoreSquared / (4 * matchCount²))) / (1 + zScoreSquared / matchCount)
// where winPct = wins/matches, matchCount = matches, zScore = 1.96, zScoreSquared = zScore * zScore
```

This ensures sample size is weighted: a day with 27/28 (96.4%) ranks above 4/4 (100%) because the larger sample provides higher statistical confidence. The display still shows the raw win% (`pct`) and win count (`wins`) — the Wilson Score is used only for selection.

## 6. ELO Day Bridge Mechanism

### Problem

The Oli Tracker API returns at most **2 day buckets** (today + yesterday). When `scraperTransformer` computes ELO deltas from this payload, the **absolute oldest match** (yesterday's first match) has no "previous entry" to subtract from — its delta is forced to `0`, causing the daily `netChange` to be underreported.

### Solution

Each history entry now stores `endElo` — the confirmed ELO at the end of that day (`days[1].currentElo` from the API). On the next fetch, `playerService` reads this value from the most recent complete-day history entry and passes it as `bridgeElo` to `scraperTransformer`.

### Data Flow

```text
Cron D:    days[1] = day D-1 (yesterday) → save history entry { ..., endElo: X }
Cron D+1:  read history.find(d => d.date === "day D-1")?.endElo → bridgeElo = X
           scraperTransformer: oldest.change = oldest.elo - bridgeElo (instead of 0)
           netChange now includes the first match's delta ✅
```

### Scope

| Consumer | Bridge applied? | Notes |
| --- | --- | --- |
| Overlay (`source='overlay'`) | ❌ No | Only renders today's card, skipped for Redis efficiency |
| Search card — today (days[0]) | ❌ No | Cross-day delta already correct (days[1] is in payload) |
| Search card — yesterday (days[1]) | ✅ Yes | Oldest match delta computed from bridge |
| Season history (cron) | ✅ Yes | `netChange` saved includes first-match delta |

### Backward Compatibility

Entries persisted before this feature have `endElo: null`. The bridge lookup returns `null` gracefully — `null` bridge = `change=0` for the oldest match (previous behavior). No migration required.

## 7. `activeDays` and `totalGain` Counter Drift

### Problem

`activeDays` and `totalGain` are append-only counters incremented by `applyDayUpdate` on each history insert or update. They are **never decremented or recalculated**, even when:

- An entry is corrected and the `gain` changes (in-place update, counter not adjusted)
- Corrupted data prevents a history write that already incremented the counter
- Future pruning logic removes history entries without adjusting the counters

Both counters can silently diverge from the actual history array and produce incorrect averages or totals if used directly.

### Canonical Pattern

Never use `stats.activeDays` or `stats.totalGain` from Redis directly. Always derive at read time:

```js
const activeDays = stats.history.filter(h => h.matches > 0).length || 1;
const totalGain  = stats.history.reduce((sum, h) => sum + (h.gain || 0), 0);
```

`activeDays` matches the **skip rule** in §1 (`matches === 0` entries must not count toward the average denominator). `totalGain` derived from history is immune to counter drift and always reflects the actual recorded gains.

### Implementation

`playerService._buildSeasonalDTO` derives both values from history before building the seasonal DTO. `seasonRenderer.js` applies the same derivation client-side as a defense-in-depth layer.

## 8. Force Sync — Admin Override (`source=force-cron`)

### Problem

On the first day of a new Fortnite season, the Oli API returns `elo.change: null` and `elo.start: null` for all players — the system cannot determine the per-match delta baseline yet. The standard cron path sets `netIsApiCorrupted: true` and skips persistence, leaving day-1 with zero recorded gain.

### Solution

The Admin Dashboard exposes a **"Push Force Sync"** button that triggers `GET /api/search/:player?source=force-cron`. The controller only accepts this source from trusted callers (`req.user?.role === 'admin'`). Non-admin requests are silently downgraded to `source='lookup'`.

`playerService` detects `source === 'force-cron'` and calls `applyDayUpdate(stats, day, true)`.

### Gain Calculation (force path)

```js
gain = apiNetEnd - (apiNetStart ?? 0)
```

| Scenario | `apiNetStart` | `apiNetEnd` | Result |
| --- | --- | --- | --- |
| Season day-1 (no prior ELO) | `null` | `3603` | `3603 - 0 = 3603` |
| Mid-season (force recovery) | `3000` | `5000` | `5000 - 3000 = 2000` |
| Both null (full API failure) | `null` | `null` | `0 - 0 = 0` (safe no-op) |

### Safety Contracts

- Guards in §1 (`shouldSkipUpdate`) still apply — `Today`, `Live Session`, and `matches === 0` are blocked even with `force=true`.
- Idempotent (§3): pressing the button twice writes the same `gain` → dirty-check returns `false` → no double-write.
- Cron path is unaffected — `force` defaults to `false` and the `netIsApiCorrupted` guard remains active.
