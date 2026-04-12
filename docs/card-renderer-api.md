# CardRenderer — API Reference

> Last updated: April 12, 2026
> Pattern: Parameter Object (refactored from Long Parameter List)

---

## `CardRenderer.buildDayCard(day, context)`

Generates the full HTML string for a single day result card displayed in the lookup view.

### Parameters

| Param | Type | Required | Description |
|---|---|---|---|
| `day` | `Object` | ✅ | Day data object from the API response. |
| `context` | `Object` | ✅ | Rendering context (Parameter Object pattern). |
| `context.username` | `string` | ✅ | Epic Games username. |
| `context.url` | `string` | ✅ | Player profile URL to Oli Tracker (web-facing). |
| `context.showName` | `boolean` | ❌ (default: `false`) | Whether to render the player header section (name, rank, next rank chips). |
| `context.nextRankInfo` | `Object\|null` | ❌ (default: `null`) | Next promotion rank info (`{ targetRank, targetElo, eloNeeded }`). |
| `context.leadRankInfo` | `Object\|null` | ❌ (default: `null`) | Current rank defense info (`{ targetRank, targetElo, leadElo }`). |
| `context.seasonal` | `Object\|null` | ❌ (default: `null`) | Seasonal stats for the Radar section. |
| `context.usedFallback` | `boolean` | ❌ (default: `false`) | If `true`, displays the match-grouping info tooltip. Set when data came from the HTML scraper (not the Oli Tracker API). |

### Returns

`string` — The full HTML for a `.result-card` element.

---

## Conditional Rendering: Match Grouping Tooltip

The `info-icon` explaining match grouping differences only renders when **both** conditions are true:
1. `matchCount !== day.entries.length` (there is a discrepancy).
2. `context.usedFallback === true` (data came from the HTML scraper).

**Rationale:** The Oli Tracker API returns individual matches, so a discrepancy in API results would be an unexpected server-side grouping, not a UI concern. The tooltip is intentionally suppressed for API-sourced data.

---

## External Link

The "View full stats on Oli Tracker" link uses `context.url`, which is set by `scraper/index.js` at data-fetch time.

**URL format (set in `scraper/index.js`):**
```
https://olitracker.com/stats/{encodeURIComponent(username)}?timestamp=seasonal&group=ranked
```

This keeps the URL as a **Single Source of Truth** in the backend. The renderer is a pure consumer.

---

## Usage Example (UIController)

```javascript
window.buildDayCard(day, {
  username: data.username,
  url: data.url,
  showName: isFirst,
  nextRankInfo: isFirst ? data.nextRank : null,
  leadRankInfo: isFirst ? data.leadRank : null,
  seasonal: isFirst ? data.seasonal : null,
  usedFallback: data._usedFallback
});
```
