# 📡 Telemetry & Event System

This document outlines the tracing ecosystem used in Nikov Tracker. Every request is tagged with a `source` and a `trigger` to provide granular analytics in the Admin Dashboard.

---

## 🌍 Request Sources (`source`)
Identifies where the request originated.

| Source | Description | Impact |
| :--- | :--- | :--- |
| `web` | Direct lookup from the main dashboard search bar. | High Priority |
| `overlay` | Live Streamer Overlay. Triggers the **Stealth Sequencer**. | Medium Priority (Throttled) |
| `compare` | Multi-player comparison tool. | High Priority |
| `admin` | Internal bypass requests (TTL=0). | Critical |
| `cron` | Automatic scheduled backfill (Vercel Cron). | Background |

---

## ⚡ Interaction Triggers (`trigger`)
Specific events that initiated the request.

### 🔍 User Actions
- `manual_click`: Clicking the search/track button.
- `enter_key`: Pressing Enter in the input field.
- `initial_page_load`: Direct URL access with `?name=`.
- `tab_switch_to_season`: Clicking the "Season" tab.
- `apply_suggestion`: Clicking a name from the Top 100 dropdown.

### 🔄 Automatic & Background
- `auto_refresh_timer`: Periodic sync while tab is active (7 min).
- `visibility_wake`: Refresh triggered when returning to an inactive tab.
- `radar_click_activate`: Manual activation of daily tracking.
- `radar_activation_on_today`: Auto-detection of radar lease on first load.

### 🛡️ System & Cron
- `cron_nightly_sync`: Global sync for all tracked players.
- `leaderboard_refresh`: Periodic update of the Top 100 cache.

---

## 🔬 Event Tracking Flow
Every interaction is passed to the `lookup(isBackground, trigger)` function, which propagates the metadata to the backend for logging and anti-fraud monitoring.

```javascript
// Internal lookup structure
async function lookup(isBackground = false, trigger = 'unknown') {
  // ...
  const data = await fetchPlayerData(username, 'lookup', trigger);
  // ...
}
```
