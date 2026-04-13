> **⚠️ LEGACY ARCHIVE:** This document describes the overlay architecture prior to the
> Oli API migration (V4.0). The HMAC `?key=` auth and single-valve `STEALTH_GAP` system
> described here have been removed. See `docs/features/overlay.md` for current spec.

---

# Feature: Overlay — Legacy Architecture (V3.4 — Pre Oli API)

The Overlay is a high-fidelity, real-time HUD designed for broadcasters (OBS, Streamlabs, TikTok Live Studio). It operates as a high-performance widget with specialized logic for different streaming environments.

## 1. Visual HUD Logic (Piece-by-Piece)

The overlay UI is optically balanced for clarity at any scale:

*   **Rank Badge & The Crown 👑:** Displays the current rank emblem. If the player is ranked **#1**, a golden crown is rendered above the rank.
*   **ELO Precision:** Shows the true current standing. For the #1 player, it dynamically displays the **ELO Lead** over the runner-up.
*   **The Progress Bar:**
    *   **Standard:** Shows "ELO Needed to [Next Rank]".
    *   **Peak Mode:** For players at the absolute top, it shifts to showing the current gap between them and the next active competitor.
*   **Daily Progression:** Color-coded net change for the current session (e.g., `+45 TODAY` in green, `-12 TODAY` in red).

## 2. Technical Architecture (Zero-Collision)

To manage high concurrency without triggering redundant scrapes:

*   **Leader/Shadow Model:**
    *   If multiple instances of the same overlay are open (e.g., TikTok Studio + Browser Preview), the first one to request data is the **Leader** (it triggers the active scrape).
    *   Subsequent instances detect the active cache and become **Shadows**, simply mirroring the Leader's data without generating new server requests.
*   **Platform Jittering:** Every platform uses a specific randomized delay (e.g., 300ms–800ms) during the handshake to ensure a stable Leader/Shadow hierarchy is established.
*   **HMAC Security:** All overlay links are signed with a private HMAC key (`&key=`). Unauthorized access without a valid signature results in an immediate `403 Forbidden`.

## 3. Streaming Environment Detection

The widget adapts its behavior based on the host application:

*   **TikTok Live Studio:**
    *   Applies specialized CSS transforms for better readability on TikTok's mobile-first vertical layout.
    *   Filters out diagnostic logs to prevent cluttering the limited debug console in TikTok's browser implementation.
*   **OBS / Streamlabs:**
    *   Leverages the **OBS Source API** to monitor visibility.
    *   **Smart Pause:** If the overlay source is hidden or the stream is paused, the widget enters a low-power mode, suspending all API polling until visibility is restored.

## 4. Polling & Health

Performance is managed through a multi-tier sequencer:

*   **Stealth Sequencer:** Requests are never made at exactly the same interval. It uses randomized gaps (e.g., 60s to 120s) to mimic human behavior and bypass bot detection.
*   **45-Minute Inactivity Hibernation:** If no ELO change is detected for 45 consecutive minutes, the overlay stops polling and displays a static "Idle" state. It "wakes up" automatically once it detects a manual refresh from the dashboard or a significant background update.
*   **Error Throttling:** If the server returns a `503` (Lockdown) or `429` (Rate Limit), the overlay enters a "Standby" cooldown, increasing the retry gap exponentially until the system is healthy.

## 5. Admin Controls & Governance

The widget is subject to real-time administrative oversight via the Command Center:

*   **The Allowlist (Access Control):** Access is restricted to a whitelist of EPIC usernames. If a player is not on the admin-defined list in Redis (`config:overlay -> allowedPlayers`), the widget will stop polling and return a `403 Unauthorized`.
*   **Global Valve (The Kill-Switch):** Admins can manually trigger a "Global Hibernation" by setting the minimum refresh rate to `0`. This forces all active widgets into a low-power loop, effectively pausing system-wide scraping during emergencies.
*   **Congestion Scaling:** The admin dashboard manages the `Scaling Step`. As total unique overlay users increase, the system automatically slows down global refresh rates (e.g., 1.2x, 1.5x) to prevent resource exhaustion.
*   **Manual Refresh Injection:** Admins can force an immediate cache bust for specific players, allowing them to override the standard polling cycle for troubleshooting or feature demonstrations.
