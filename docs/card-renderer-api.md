# CardRenderer — API Reference

> Last updated: April 17, 2026
> Pattern: Parameter Object (refactored from Long Parameter List)

---

## `CardRenderer.buildDayCard(day, context)`

Generates the full HTML string for a single day result card displayed in the lookup view.

### Parameters

| Param | Type | Required | Description |
| --- | --- | --- | --- |
| `day` | `Object` | ✅ | Day data object from the API response. |
| `context` | `Object` | ✅ | Rendering context (Parameter Object pattern). |
| `context.username` | `string` | ✅ | Epic Games username. |
| `context.url` | `string` | ✅ | Player profile URL to Oli Tracker (web-facing). |
| `context.showName` | `boolean` | ❌ (default: `false`) | Whether to render the player header section (name, rank, next rank chips). |
| `context.nextRankInfo` | `Object\|null` | ❌ (default: `null`) | Next promotion rank info (`{ targetRank, targetElo, eloNeeded }`). `eloNeeded` is `targetElo - playerElo`, floored at `1` on an ELO tie (1 point overtakes the rank above); `null` when the target is below the player. |
| `context.leadRankInfo` | `Object\|null` | ❌ (default: `null`) | **Threat** chip: the player ranked just below who is chasing you (`{ targetRank, targetElo, leadElo }`). Label renders as "Threat" in the UI. |
| `context.seasonal` | `Object\|null` | ❌ (default: `null`) | Seasonal stats for the Automated Sync status. |
| `context.avatar` | `string\|null` | ❌ (default: `null`) | URL from `cached_avatar` (Oli Tracker API). Renders a circular `<img class="player-avatar">` (or `<video class="player-avatar" autoplay loop muted playsinline>` for `.mp4`/`.webm` videos) in the left slot of the header grid, next to the player name. `null` on scraper-fallback path — header renders without image. Only passed for the first card (`showName: true`). |

### Returns

`string` — The full HTML for a `.result-card` element.

---

## Conditional Rendering: Match Grouping Tooltip

The `info-icon` explaining match grouping differences renders whenever:

1. `matchCount !== day.entries.length` (there is a discrepancy between session records and individual match count).

**Rationale:** Both the scraper and the Oli Tracker API can return session groups (entries representing N individual matches). When the API returns a group with `m.matches > 1`, `apiAdapter` marks it with `isGrouped: true` and the transformer emits a `×N:+delta` chip — producing a `totalMatches` higher than `entries.length`. The tooltip is contextual: it only appears when it has something to explain.

> Last updated: April 13, 2026 — `usedFallback` parameter removed; info icon now unconditionally driven by matchCount discrepancy, applicable to both API and scraper-sourced data.

---

## Conditional Rendering: ELO Tracking Unavailable

Oli Tracker only exposes live ELO numbers via API for players ranked within ~top 1,000. For players outside this range:

1. Guard condition: `day.currentElo == null || day.currentElo === 0`.
2. Rendering behavior:
   - Full card structure (`.elo-section` with win rate/kills/matches and `.breakdown` with individual match chips) is **preserved**.
   - Renders `.alert.alert--info.alert--card-inline` contextual notice at the **bottom** of the card, explaining that while matches and stats are tracked, ELO deltas will only appear once in range.
3. Header rank fallback: `_buildPlayerHeader` falls back to `context.headerRank` whenever `day.rank` is absent on a day bucket, ensuring rank badges (e.g. `#16093 Unreal`) always render.

---

## Rank Chip Cold-Start Behavior (Skeleton + Retry)

When the leaderboard cache is cold (first render after server start), `nextRankInfo` and `leadRankInfo` may be `null` even for Unreal-ranked players.

**Rendering rules:**

- `day.rank` exists + `nextRankInfo` is `null` → skeleton chip rendered (shimmer animation, `height: 30px`)
- `UIController.setResult` schedules a 4-second retry via `fetchPlayerData(username, 'rank-chip-retry')`
- On retry success: `setResult` re-renders the card replacing skeletons with real chips
- On retry failure (network, 401): skeletons remain; user can refresh manually

---

## External Link

The "View full stats on Oli Tracker" link uses `context.url`, which is set by `scraper/index.js` at data-fetch time.

**URL format (set in `scraper/index.js`):**

```text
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
  seasonal: isFirst ? data.seasonal : null
});
```
