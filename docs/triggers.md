# ⚡ Request Triggers & Sources

This document defines the **Request Context** used by the Nikov Tracker backend. Triggers and Sources help the system identify the intent behind every API call, allowing for precise telemetry, cost audit, and anti-abuse monitoring.

---

## 🌍 Request Sources (`source`)

Identifies where the request originated from a structural perspective.

| Source | Description | Priority |
| :--- | :--- | :--- |
| `web` | Direct lookup from the main dashboard search bar. | High |
| `overlay` | Live Streamer Overlay (OBS, TikTok Studio, etc.). | Medium (Throttled) |
| `compare` | Multi-player comparison tool. | High |
| `admin` | Internal bypass requests from the Admin Panel. | Critical (Bypass Cache) |
| `cron` | Automatic scheduled backfill tasks (Vercel Cron). | Background |

---

## 🔍 Interaction Triggers (`trigger`)

Specific events that initiated the request.

### 💻 Website

The Website appends context to triggers based on the active tab (e.g., `manual_click_on_today`).

| Trigger | Description |
| :--- | :--- |
| `manual_click` | User clicked the "Track" or "Compare" button. |
| `enter_key` | User pressed the Enter key in the search input. |
| `dropdown_select` | User selected a player from any dropdown section (ME, Favorites, Recent Searches, or Top 100). |
| `initial_page_load` | Auto-lookup triggered on page load when a player name is pre-filled in the URL or session. Does **not** write to Recent Searches history. |
| `leaderboard_suggestions` | Initial fetch of the Top 100 list for search suggestions. |
| `compare_lookup` | Individual player fetch within a comparison request. |
| `compare_search_on_compare` | Multi-player comparison request initiated from the Compare tab. |
| `admin_manual_sync` | Manual per-player sync triggered from the Admin Activity Log. |
| `rank-chip-retry` | **Auto-retry:** Fired 4s after a player lookup when leaderboard cache was cold and rank chip data (`nextRank`/`leadRank`) was missing from the initial response. Transparent to the user — skeleton chips are replaced with real data on success. |

### 🎥 Overlay (OBS / Streaming)

The Overlay uses smart polling logic to minimize server load.

| Trigger | Description |
| :--- | :--- |
| `initial_overlay_load` | First data fetch when the overlay source is loaded. |
| `scheduled_refresh` | Regular periodic sync based on server-provided intervals. |
| `smart_pause_check` | **Self-Correction:** Occurs every 60s when the OBS recording state is active but streaming is paused. |
| `initial_handshake` | Specialized trigger for the initial GA4 `overlay_open` event. |
| `preview_snapshot` | Single static load for the "Overlay Preview" in the Dashboard. |
| `visibility_wake` | Automated sync when the OBS source becomes visible/active. |
| `web_view` | Single load when the overlay URL is opened in a standard web browser. |

### 🤖 Automated Background Tasks (CRON)

Centralized maintenance and stealth protocols.

| Trigger | Description |
| :--- | :--- |
| `cron_leaderboard_refresh` | Daily sync of the global top 500 cache from the Oli Tracker Battle Royale leaderboard (`GET /api/admin/refresh-leaderboard`). |
| `cron_reload_leaderboard_refresh` | Sync of the top 500 cache from the Oli Tracker Ranked Reload leaderboard (`GET /api/admin/refresh-leaderboard?mode=reload`). |

---

## 🔬 Telemetry Flow

Every request is passed through the `fetchPlayerData(username, source, trigger)` utility.

```javascript
// Example Overlay Refresh Call
refreshTimeoutId = setTimeout(() => {
    runRefreshLoop('smart_pause_check');
}, 60000);
```

> [!NOTE]
> The backend logs these strings in Redis/Vercel KV to generate the "Live Activity" feed in the Admin Dashboard.
