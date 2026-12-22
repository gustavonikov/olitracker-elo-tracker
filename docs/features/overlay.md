# Feature: Overlay — Streaming Widget (V4.0 — Oli API Edition)

The Overlay is a high-fidelity, real-time ELO HUD designed for broadcasters (OBS, Streamlabs, TikTok Live Studio). It uses the official Oli Tracker JSON API as its primary data source, with automatic HTML-scraper fallback.

---

## 1. Visual HUD Logic

The overlay UI is optically balanced for clarity at any scale:

* **Rank Badge & The Crown:** Displays the current rank emblem. If ranked **#1**, a layout-aware inline SVG crown is rendered with theme-matched colors and glow effects: gold for Classic/Simplified, Storm Red (`#ff3355`) for Gokudera, Rain Cyan (`#00f0ff`) for Yamamoto, Sky Orange/Gold (`#ff9500`) for Tsuna, Lightning Green (`#4ade80`) for Lambo, Sun Lemon Yellow (`#facc15`) for Ryohei, Mist Indigo (`#818cf8` with a crimson `#dc2626` center gem) for Mukuro, and Cloud Magenta (`#d897e2`) for Hibari. For seasonal Christmas layouts (`winterfest`, `frostbite`, `giftbox`, `xmas-night`, `silent-night`), the `#1` badge displays a golden Christmas star SVG (`#f5d08a`) instead of a crown.
* **ELO Precision:** Shows true current standing. For the #1 player, dynamically shows the **ELO Lead** over the runner-up.
* **Progress Bar:**
  * **Standard:** Shows "ELO Needed to [Next Rank]".
  * **Peak Mode:** For players at the absolute top, shows the gap between them and the next active competitor.
* **Daily Progression:** Color-coded net change (`+45 TODAY` / `-12 TODAY`).

---

## 2. Authentication

Overlay URLs use **JWT token** authentication via the `?token=` query parameter.

```text
/overlay.html?id=<epicId>&token=<jwt>&platform=twitch&layout=hibari-h
```

The JWT is injected by the dashboard's `updateOverlayView()` from `SESSION_TOKEN` (the logged-in user's session). Tokens are valid for **365 days**, ensuring OBS Browser Sources never disconnect mid-stream. Legacy HMAC `?key=` authentication has been fully removed.

---

## 3. Data Source Strategy (Oli API Direct)

The overlay fetches data via `GET /api/overlay/:id`. The `:id` param **must be a 32-char Epic UUID** — display names are rejected with `400` to protect the Redis quota (Zero-Redis-Tax policy).

1. **Direct Fast-Path:** Oli Tracker JSON API (`/api/v1/stats/br/` via `epicId`) — fast, efficient, no HTML parsing.
2. **Resilience & Retry:** Transient errors (429/5xx) execute 1 immediate retry. Timeouts (408) are normalized to 503 without retry.
3. **Upstream Details:** Error responses preserve raw Oli API status and body under `upstream` for observability.

---

## 4. Concurrency Control & Rate Gate

The overlay uses the configured API refresh rate valve to balance data freshness with API rate limits:

| Valve | Trigger | Purpose |
| --- | --- | --- |
| 🚀 API Valve | All valid requests | Fast, stable polling adhering to `API_MIN_GAP` |

Configurable live from the Admin Dashboard (`min`, `max`, and `step`) without a server restart.

**Kill-Switch:** Setting API Min = `0` forces all overlays into maintenance hibernation (10-minute loop).

**Kill-Switch:** Setting API Min = `0` forces all overlays into maintenance hibernation (10-minute loop).

### 4.1 Concurrency Multiplier (Step)

When more than one overlay is active simultaneously, the server automatically stretches the polling intervals to reduce load. The formula applied per response is:

```text
multiplier = 1 + (activePlayers - 1) * step
effectiveMin = baseMin * multiplier
effectiveMax = baseMax * multiplier
```

* `activePlayers` = unique players detected in the concurrency window (5-minute sliding ZSET).
* `step` controls how aggressively intervals grow per extra active player.
  * Higher step → faster interval growth → more conservative under load.
  * Lower step → slower growth → more responsive under load at the cost of more API calls.
* The multiplier is applied server-side and sent back to the client via `overlayConfig.forceNextPoll` — the client never decides its own interval.
* Hard floor: `min` is always clamped to at least 8000ms regardless of valve config.

### 4.2 Rate Gate — The Hard Serialization Floor

Independent of the overlay polling interval, the server enforces a minimum gap between consecutive external API calls via the **Rate Gate** (`playerService.js`):

```text
waitTime = max(apiGap - timeSinceLastApiCall, scraperGap - timeSinceLastScraperCall)
if waitTime > 0: await sleep(waitTime)
```

* `API_MIN_GAP`: minimum seconds between consecutive Oli API calls.
* `SCRAPER_MIN_GAP`: minimum seconds between consecutive scraper calls (more conservative — Cloudflare risk).
* The Rate Gate is **in-process** (Node.js memory). In serverless environments (Vercel), each warm instance has its own independent gate — it does not coordinate across instances.
* With a single active overlay and long polling intervals, the Rate Gate is never triggered. It only acts as a hard floor when **multiple overlays fire within the same gap window** — serializing the burst and preventing concurrent hits on the external API.
* **Concurrency Escape Valve (Race Condition):** The gate contains an intentional race condition for millisecond-level concurrency. Because `lastApiCallTimestamp` is only updated *after* the fetch completes, simultaneous requests arriving <500ms apart will read the stale timestamp and bypass the gate together. This is maintained as a deliberate "escape valve" — enforcing strict serial queuing would cause exponential wait times during burst loads, inevitably triggering `504 Gateway Timeouts` on Vercel.

---

## 5. Streaming Environment Detection

The `isStreamingActive()` function governs whether the Smart Pause throttles polling. Behavior varies by environment:

| Environment | Detection | Smart Pause Behavior |
| --- | --- | --- |
| **Browser / Preview** | No `window.obsstudio` | Always active — never pauses |
| **OBS Studio** | `window.obsstudio` + UA `OBS` | Uses `getStatus()` — pauses when recording-only |
| **Streamlabs Desktop** | UA contains `SLD` (e.g. `OBS/30.2.3 SLD`) | Always active — bypasses `getStatus()` (their implementation returns `streaming: false` even when live) |

> **Key note:** Streamlabs injects `window.obsstudio` for OBS compatibility but their `getStatus()` does not reliably report `streaming: true`. Detection relies on the `SLD` signature in the User-Agent, **not** the string `"Streamlabs"`. The bypass (`isStreamlabs() → return true`) prevents Smart Pause from permanently throttling Streamlabs overlays.

* **TikTok Live Studio:** Specialized CSS transforms + filtered diagnostic logs via `runTikTokDiagnostics()`.

---

## 6. Client-Side Cache (Redis Saving)

The overlay maintains a 30s in-tab client cache (`StorageService`). On cache hits, the UI updates instantly without a new server request, dramatically reducing Redis read costs and improving perceived performance.

---

## 7. Polling Health & Resilience

* **Jitter:** First load uses `1–5s` randomized delay to stagger initial handshakes across platforms, letting the backend Sticky Cache pair Leader/Shadow sessions correctly.
* **`503` Lockdown:** If circuit breaker fires, overlay enters cool-down (default 30min), showing a maintenance message.
* **Visibility Wake-Up:** Only applies to real streaming environments (OBS/Streamlabs/TikTok). If the OBS Browser Source was inactive longer than the current `min` valve interval, the overlay triggers an immediate catch-up sync on visibility restore. **Web browser views and preview iframes are snapshot-only** — they never re-poll on wake, regardless of how long the tab was inactive.
* **Persistence Fail-Safe:** Last valid ELO/rank are stored in `localStorage` and shown immediately on load to prevent blank flashes during the first network round-trip. Entries are only written when the server returns a fresh ELO, only hydrated for same-day transient glitches, and automatically purged when a player is unranked in the current season or outside the tracked ELO top (`promotionProgression` active without ELO).

---

## 8. Admin Controls

* **Allowlist:** Only players in `config:overlay -> allowedPlayers` (Redis) can receive data. Others get `403` immediately.
* **Two-Valve Config:** Admin Dashboard has independent controls for API and Scraper valves (min, max, step) + global allowed players list.
* **Per-Player Force Hibernation (V6.4):** The `hibernatedPlayers` field in `config:overlay` (Redis Hash) allows the admin to permanently hibernate a specific player's overlay without affecting others. Players in this list receive the same hibernation response as the global kill-switch (`hibernation: true`, 10-minute poll interval) until manually removed. Checked server-side in `playerController.getOverlayStats` immediately after the permission guard — zero extra Redis cost (piggybacks on the existing `HGETALL`). Admins are always exempt. Effective within 5 minutes (config cache TTL).
* **One-Shot Seeder:** `POST /api/admin/seed-epic-ids` resolves and persists `epicId` for all registered users without one (needed for Oli API to work).

---

## 9. Layout System (Vongola Multi-Layout)

The overlay supports multiple named layouts via the `?layout=` URL parameter. Each layout is a distinct visual variant mapped to a character from the Vongola universe.

### Available Layouts

| Layout | Character | Orientation | Status |
| --- | --- | --- | --- |
| `classic-h` | Classic (Default Purple Base) | Horizontal (rank left / ELO right) | ✅ Default |
| `classic-v` | Classic (Default Purple Base) | Vertical (rank top / ELO bottom) | ✅ Implemented |
| `simplified-h` | — | Horizontal (rank left / ELO right, no daily gain) | ✅ Implemented |
| `simplified-v` | — | Vertical (rank top / ELO bottom, no daily gain) | ✅ Implemented |
| `yamamoto-h` | Yamamoto 🌧️ (Rain) | Horizontal (rank left / ELO right) | ✅ Implemented |
| `yamamoto-v` | Yamamoto 🌧️ (Rain) | Vertical (rank top / ELO bottom) | ✅ Implemented |
| `gokudera-h` | Gokudera 🌪️ (Storm) | Horizontal (rank left / ELO right) | ✅ Implemented |
| `gokudera-v` | Gokudera 🌪️ (Storm) | Vertical (rank top / ELO bottom) | ✅ Implemented |
| `tsuna-h` | Tsuna 🌌 (Sky / Aurora) | Horizontal (rank left / ELO right) | ✅ Implemented |
| `tsuna-v` | Tsuna 🌌 (Sky / Aurora) | Vertical (rank top / ELO bottom) | ✅ Implemented |
| `lambo-h` | Lambo ⚡ (Lightning) | Horizontal (rank left / ELO right) | ✅ Implemented |
| `lambo-v` | Lambo ⚡ (Lightning) | Vertical (rank top / ELO bottom) | ✅ Implemented |
| `ryohei-h` | Ryohei ☀️ (Sun) | Horizontal (rank left / ELO right) | ✅ Implemented |
| `ryohei-v` | Ryohei ☀️ (Sun) | Vertical (rank top / ELO bottom) | ✅ Implemented |
| `mukuro-h` | Mukuro 🌫️ (Mist) | Horizontal (rank left / ELO right) | ✅ Implemented |
| `mukuro-v` | Mukuro 🌫️ (Mist) | Vertical (rank top / ELO bottom) | ✅ Implemented |
| `hibari-h` | Hibari ☁️ (Cloud) | Horizontal (rank left / ELO right) | ✅ Implemented |
| `hibari-v` | Hibari ☁️ (Cloud) | Vertical (rank top / ELO bottom) | ✅ Implemented |
| `winterfest-h` | Winterfest 🎄 (Pine & Ornaments) | Horizontal (rank left / ELO right) | ✅ Implemented |
| `winterfest-v` | Winterfest 🎄 (Pine & Ornaments) | Vertical (rank top / ELO bottom) | ✅ Implemented |
| `frostbite-h` | Frostbite ❄️ (Gelo Cristal & Ice) | Horizontal (rank left / ELO right) | ✅ Implemented |
| `frostbite-v` | Frostbite ❄️ (Gelo Cristal & Ice) | Vertical (rank top / ELO bottom) | ✅ Implemented |
| `giftbox-h` | Gift Box 🎁 (Metallic Gold Ribbon) | Horizontal (rank left / ELO right) | ✅ Implemented |
| `giftbox-v` | Gift Box 🎁 (Metallic Gold Ribbon) | Vertical (rank top / ELO bottom) | ✅ Implemented |
| `xmas-night-h` | Xmas Night 🛷 (Sleigh, Cottage & Snow) | Horizontal (rank left / ELO right) | ✅ Implemented |
| `xmas-night-v` | Xmas Night 🛷 (Sleigh, Cottage & Snow) | Vertical (rank top / ELO bottom) | ✅ Implemented |
| `silent-night-h` | Silent Night 🌟 (Nativity / Desert Horizon) | Horizontal (rank left / ELO right) | ✅ Implemented |
| `silent-night-v` | Silent Night 🌟 (Nativity / Desert Horizon) | Vertical (rank top / ELO bottom) | ✅ Implemented |

> **Fallback & Native Hibari Layouts:** `?layout=hibari-h` and `?layout=hibari-v` are now native Cloud Flame layouts (the legacy alias to `classic-h` / `classic-v` has been removed). If `?layout=` is absent or invalid, the system defaults to `classic-h` with zero console error.

### URL Structure

```text
/overlay.html?id=<epicId>&token=<jwt>&platform=twitch&layout=classic-v
```

### Dashboard Integration

* The dashboard Layout Dropdown auto-injects `&layout=<selected>` into the generated overlay URL.
* **OBS recommended dimensions** are dynamically updated per layout: `classic-h` → `330×70px`, `classic-v` → `164×100px`, `simplified-h` → `200×56px`, `simplified-v` → `164×88px`, `yamamoto-h` → `330×70px`, `yamamoto-v` → `164×100px`, `gokudera-h` → `330×70px`, `gokudera-v` → `164×100px`, `tsuna-h` → `330×70px`, `tsuna-v` → `164×100px`, `lambo-h` → `330×70px`, `lambo-v` → `164×100px`, `ryohei-h` → `330×70px`, `ryohei-v` → `164×100px`, `mukuro-h` → `330×70px`, `mukuro-v` → `164×100px`, `hibari-h` → `330×70px`, `hibari-v` → `164×100px`, `winterfest-h` → `330×70px`, `winterfest-v` → `164×106px`, `frostbite-h` → `330×70px`, `frostbite-v` → `164×106px`, `giftbox-h` → `330×70px`, `giftbox-v` → `164×106px`, `xmas-night-h` → `330×70px`, `xmas-night-v` → `164×106px`, `silent-night-h` → `330×70px`, `silent-night-v` → `164×106px`.

### FOIT Prevention (Flash of Incorrect Style)

When `?preview=true` is set, an inline `<script>` in `<head>` sets `html[data-preview='true']` **before the first CSS paint** — eliminating the 1–2 frame flash of OBS padding in the dashboard preview iframe.

### Design Reference

For character palettes, animation personalities, and future layout planning, see the [Vongola Theme Bible](../overlays-design/vongola-theme-bible.md).

### ELO Source Policy per Layout

The displayed ELO value and rank position use **different data sources** depending on the layout type. This is intentional:

| Layout family | ELO source | Rank source | Rationale |
| --- | --- | --- | --- |
| `classic-h`, `classic-v`, `yamamoto-h`, `yamamoto-v`, `gokudera-h`, `gokudera-v`, `tsuna-h`, `tsuna-v`, `lambo-h`, `lambo-v`, `ryohei-h`, `ryohei-v`, `mukuro-h`, `mukuro-v`, `hibari-h`, `hibari-v`, `winterfest-h`, `winterfest-v`, `frostbite-h`, `frostbite-v`, `giftbox-h`, `giftbox-v`, `xmas-night-h`, `xmas-night-v`, `silent-night-h`, `silent-night-v` | Match history — `days[0].currentElo` | Match history — `days[0].rank` | Must stay consistent with `netChange` (daily gain), which is computed from match deltas. Using a different source would make `ELO - netChange ≠ startElo`. |
| `simplified-h`, `simplified-v` | Real-time API snapshot — `headerElo` (`ranked_stats.elo`) | Real-time API snapshot — `headerRank` (`ranked_stats.rank`) | No daily gain displayed, so consistency with `netChange` is not required. Both fields always reflect the post-match state, even when the match history bucket is stale (profile cold). |

**Why match history can lag:** When a player finishes a match, the API updates `ranked_stats.elo` and `ranked_stats.rank` immediately, but the `match_history` bucket is written with a delay (or not written at all if the profile is cold). In this window, `days[0].currentElo` and `days[0].rank` reflect the pre-match values while `headerElo`/`headerRank` reflect the post-match state.

**eloNeeded ("X ELO to #3") and display policy.** Simplified layouts (`simplified-h`, `simplified-v`) no longer display the rank chip — removed for information parity with `simplified-h`. For Classic layouts, `overlay.js` recalculates `eloNeeded = Math.max(1, targetElo - snapshotElo)` when `targetElo >= snapshotElo` (an ELO tie renders `1 ELO to #N` — 1 point overtakes the rank above), and the chip is suppressed only when `snapshotElo > targetElo` client-side when `snapshotElo !== currentElo`, replacing the server value before rendering (stored in the `simplifiedLastRankHtml` variable, which — despite the name — exclusively feeds `lastRankHtml` for classic-h and classic-v via `simplifiedPayload`).

> **Rule:** Do NOT unify these two sources. The `currentElo` / `netChange` consistency on Classic layouts is load-bearing — breaking it would cause the displayed daily gain to not add up to the displayed ELO. The client-side recalculation of `eloNeeded` for Classic must stay in `overlay.js` — do NOT move it to `playerService` as it would affect all layouts.

### Promotion Progression Fallback (all layouts)

Oli only computes ELO for roughly the top 1000. Outside it, `ranked_stats['ranked-br-combined'].elo` is `null`, so both `headerElo` and `days[0].currentElo` are `0`. In that case every layout shows the division promotion progress (`promotion_progression`, 0-100) in `.o-elo-main` as a compact `50%` instead of `0 ELO`.

- **Pipeline:** `apiAdapter` (`promotion_progression` → `promotionProgression`, `null` when absent) → `scraperTransformer.transformPlayerData` (both return paths) → `playerService.processedData` → `overlay.js` (`simplifiedPayload.promotionProgression`).
- **Display rule:** `formatEloMain(currentElo, promotionProgression)` in `overlay.js` — progression is shown only when the resolved ELO is falsy **and** `promotionProgression` is a finite number. Whenever the live server response has no ELO and `promotionProgression` is present, it takes precedence over any cached `localStorage` ELO (and purges the stale cache entry); live server/leaderboard ELO always wins. Without progression the legacy `N ELO` text is kept.
- **Daily gain:** stays hidden while there is no ELO (existing `effectiveGainHtml` rule).
- **Scraper path:** legacy, always sends `promotionProgression: null`.

### Match Detection Engine — Layout-Aware (V4.3)

The server's match detection compares `previousElo` (sent by the client) against the **current ELO using the same source as the displayed value**. This is critical for consistency: detecting a change in a field the layout doesn't display would trigger a MATCH FINISH cooldown at the wrong time.

**`?simplified=1` query param (added by `overlay.js` automatically):**

When the active layout is `simplified-h` or `simplified-v`, `overlay.js` appends `&simplified=1` to the overlay request URL. The server reads `req.query.simplified === '1'` and passes `isSimplified=true` to `playerService.getPlayerData()`.

**ELO source used for detection:**

| Layout | `previousElo` stored in `eloMemory` | Server comparison source (`currentEloForDetection`) |
| --- | --- | --- |
| `classic-h`, `classic-v`, `yamamoto-h`, `yamamoto-v`, `gokudera-h`, `gokudera-v`, `tsuna-h`, `tsuna-v`, `lambo-h`, `lambo-v`, `ryohei-h`, `ryohei-v`, `mukuro-h`, `mukuro-v`, `hibari-h`, `hibari-v`, `winterfest-h`, `winterfest-v`, `frostbite-h`, `frostbite-v`, `giftbox-h`, `giftbox-v`, `xmas-night-h`, `xmas-night-v`, `silent-night-h`, `silent-night-v` | `data.days[0].currentElo` | `currentElo` (match history) |
| `simplified-h`, `simplified-v` | `data.headerElo` (snapshot) | `result.headerElo \|\| currentElo` |

**Cold-start fallback (no `previousEloOverride` in request):**

| Layout | Server fallback source |
| --- | --- |
| classic / yamamoto / gokudera / tsuna / lambo / ryohei / mukuro / hibari / winterfest / frostbite / giftbox / xmas-night / silent-night | `cachedEntry.data.days[0].currentElo` |
| simplified | `cachedEntry.data.headerElo` |

If both `eloMemory` and `searchCache` are empty (page reload + cold instance), `previousElo = 0` and no change is detected on the first poll — same behavior for all layouts.
