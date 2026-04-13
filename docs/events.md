# 📊 Analytics & Telemetry System (GA4)

This document outlines the **User Behavior Tracking** system. Unlike [Triggers](file:///c:/Users/NIKOV/Documents/codes/olitracking_mapping/docs/triggers.md), which focus on server instructions, **Events** are used for high-level business analytics in Google Analytics 4.

---

## 🧭 Behavior Events (`GA4 Events`)
Events triggered via the `window.trackTrackerEvent(eventName, params)` utility. All events now include the exact `trigger` (intent) to correlate behavior with API usage.

| Event | Description | Context |
| :--- | :--- | :--- |
| `search_player` | Successful player lookup. Includes `tab` and `trigger`. | Dashboard (Today/Season/Compare) |
| `login_attempt` | User submitted the login form. Includes `username`. | Login Page |
| `login_success` | Successful authentication. Includes `username`. | Login Page |
| `copy_overlay_link` | User successfully copied the OBS link to clipboard. | Dashboard (Overlay Tab) |
| `overlay_open` | Initial load of the OBS/TikTok overlay. Includes `platform`. | Streamer Overlay |
| `overlay_lockdown` | System triggered a self-throttling cooldown (503). | OBS Overlay |
| `overlay_sync_error` | Communication failure with the stats service (Red Screen). | OBS Overlay |

---

## 🔬 Event Mapping Logic (Centralized Service)
The `telemetryService.js` component wraps GA4 `gtag` and Vercel Insights, ensuring data privacy and architectural integrity. Local development environments are in **Silent Mode** to prevent data pollution.

---

## 🛡️ Privacy & Telemetry Shielding
*   **Architectural Privacy:** Roles, permissions, and system scopes are automatically stripped before being sent to GA4/Vercel (Telemetry Shielding).
*   **Behavioral Focus:** Tracking focuses on what the user does (searches, logins), not who they are in the auth hierarchy.
*   **Compliance:** No personal data (Epic ID, IP, or Email) is sent to external trackers.

```javascript
// Tracking a search action
window.trackTrackerEvent('search_player', {
    username: 'nikov 晓',
    tab: 'lookup'
});
```

### Flow Separation
*   **Trigger:** Sent via API to the backend (e.g., `manual_click`).
*   **Event:** Sent directly to Google Analytics (e.g., `search_player`).

---

## 🛡️ Privacy & Compliance
*   No personal data (Epic ID, IP, or Email) is sent to GA4.
*   The `project` parameter is always set to `NikovTracker` for multi-app sorting.
