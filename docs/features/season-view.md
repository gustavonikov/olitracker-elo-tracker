# Season View — Feature Documentation

## Overview

The Season View renders the player's historical ELO data grouped by calendar month. It is built by `SeasonRenderer` (`public/js/renderers/seasonRenderer.js`) and consumed by `uiController.js`.

## Month Header Metrics

Each month section renders the following stats in its header:

| Chip | Formula | Visibility |
| --- | --- | --- |
| **TOTAL GAIN** | Sum of all daily `gain` values in the month | Always |
| **AVG GAIN** | `totalGain / activeDays` (days where `matches > 0`) | Always |
| **AVG WIN** | `totalWins / totalMatchesWithWins * 100` | Only when win data is present |
| **PERF** | `(monthAvg / prevMonthAvg - 1) * 100` | Only from the 2nd month onwards |

## PERF Chip — Business Rule

**Semantic:** Month-over-month performance delta. Compares the current month's `AVG GAIN` against the immediately preceding month's `AVG GAIN`.

**Visibility policy:**

- The **first (oldest) month** of the season **never displays PERF** — there is no prior month to compare against.
- Every subsequent month displays PERF as a signed percentage (e.g. `+50% PERF`, `-42% PERF`).
- If the previous month's `avg` is `0` (e.g. all days had zero matches), PERF is suppressed (`null`) to avoid division by zero.

**Rendering guard:**

```js
${data.perf != null ? `<span class="month-perf ${perfClass}">...</span>` : ''}
```

**Calculation location:** `_groupHistoryByMonth()` — after all groups are built, months are sorted chronologically and each month (index > 0) receives:

```js
groups[key].perf = Math.round(((groups[key].avg / prevAvg) - 1) * 100);
```

## Season Header Stats

The top stats bar derives its values **dynamically from `history`** at render time — never from stale Redis counters:

| Stat | Source |
| --- | --- |
| **DAILY AVG** | `totalGain / activeDays` (season-wide) |
| **PEAK ELO** | `seasonal.peak` from Redis |
| **PEAK WIN %** | `seasonal.peakWinRate` from Redis |
| **AVG MATCHES** | `totalMatches / activeDays` |

## Active Days Definition

`activeDays` counts only history entries where `matches > 0`. Days with zero matches are excluded from all average calculations to prevent dilution.
