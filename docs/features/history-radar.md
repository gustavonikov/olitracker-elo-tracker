# Feature: History Radar (Seasonal Tracking)

The History Radar is an opt-in seasonal tracking feature that persists a player's daily ELO data to a historical database. It is designed to be high-performance and resource-efficient.

## 1. Visual HUD (The Season View)
The **Season** tab on the main **Site** provides a deep statistical view:
- **🧮 Seasonal Performance:** Daily Average ELO, Average Matches, and Year-to-date Peak (with date).
- **🟩 The Chip Grid:** A color-coded visualization of the daily ELO delta.
    - **Grey:** 0 ELO (No change/Inactivity).
    - **Green:** Positive ELO Gain.
    - **Blue:** Major Gain (>= 500 ELO).
    - **Pink:** ELO Loss for the session.

---

## 2. Business Logic (Policy Enforcement)
To maintain a high-performance database, the radar follows a strict "Lookup-Drive" lease model:

- **Activation:** User clicks the **Radar Icon** on a player's search card. This saves the status to Redis and the client's `nikov_radar_active` registry.
- **Lease Window:** Once active, the player enters a **30-day lease cycle**.
- **Retention Requirement:** The player's name must be **searched on the site for at least 15 active days** within that 30-day window.
- **Inactivity Pause:** If the 15-day lookup threshold is not met, the radar pauses automatically at the end of the window.
- **Recovery:** Re-activation is instant upon clicking the icon again, resetting the 30-day clock.

---

## 3. Engineering (Resource Metering & Caching)
The radar implements a multi-layer authority model to ensure "Zero-Redis Tax" where possible:

### Authority Hierarchy: LocalStorage > Redis (Nikov Tracker Optimization)
1. **Priority One (LocalStorage):** The client's browser maintains authority via player-specific keys:
    - **`radar_active_{username}` (Persistent):** Stores `true`/`false` status. Persists until the server returns a different value.
    - **`radar_visit_{username}` (Daily Expiry):** Stores the last recorded visit date (`YYYY-MM-DD`). When a new day begins, the logic triggers a new visit record.
2. **Authority Handshake:** 
    - When a player is searched, the frontend sends a `tracked` hint to the API based on its local key.
    - **Hint = false:** The backend **skips all Radar logic**, saving expensive Redis `HGETALL` and `ZSCORE` commands.
    - **Hint = null (First Time):** The backend queries the `stats:v2:tracked_players` list, responds, and the client saves the result.

### Visit Throttling
- To accurately track the "15-day rule" without redundant writes, the frontend only sends a `/api/tracking/visit` POST if the `radar_visit_{username}` is NOT today.
- This ensures that 100 searches by the same user in one day only result in **1 Redis command**, while still counting as an active search day.

### Zero-Tax Overlays
- **Overlays are 100% agnostic to the Radar.** They never query the tracking status or stats, ensuring streaming sessions are lightweight and cost-efficient.

### Persistence Guard
- Only the **Background Cron** process is permitted to write finalized match history to the Redis archival layer. Standard site lookups are strictly Read-Only for history.
