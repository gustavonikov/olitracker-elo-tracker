# Feature: History Radar (Seasonal Tracking)

The History Radar is an opt-in seasonal tracking feature that persists a player's daily ELO data to a historical database.

## 1. Visual HUD (The Season View)
The **Season** tab on the main **Site** provides a deep statistical view:
- **🧮 Seasonal Performance:** Daily Average ELO, Average Matches, and Year-to-date Peak (with date).
- **🟩 The Chip Grid:** A color-coded visualization of the daily ELO delta.
    - **Grey:** 0 ELO (No change/Inactivity).
    - **Green:** Positive ELO Gain.
    - **Blue:** Major Gain (>= 500 ELO).
    - **Pink:** ELO Loss for the session.

---

## 2. Business Logic (The 15-Day Rule)
To maintain a high-performance database, the radar follows a strict "Lookup-Drive" lease model:

- **Activation:** Initiated by the user clicking the **Radar Icon** on a player's search card.
- **Lease Window:** Once active, the player enters a **30-day lease cycle**.
- **Retention Requirement:** The player's name must be **searched on the site for at least 15 days** within that 30-day window.
- **Inactivity Pause:** If the 15-day lookup threshold is not met, the radar pauses automatically at the end of the month.
- **Recoyery:** Re-activation is instant upon clicking the icon again, but the 30-day clock resets.

---

## 3. Engineering (Resource Metering)
- **Persistence Guard:** To maximize efficiency, **writes** (SQL/Redis archival) are only permitted via the **Background Cron** process. Standard site lookups are Read-Only for the archival layer.
- **Activation Cache:** Each player profile stores their initial activation date (e.g., "April 2026") locally and server-side to maintain a consistent tracking starting point.
