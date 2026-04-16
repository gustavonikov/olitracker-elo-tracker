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
