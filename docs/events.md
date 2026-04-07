# 📊 Analytics & Telemetry System (GA4)

This document outlines the **User Behavior Tracking** system. Unlike [Triggers](file:///c:/Users/NIKOV/Documents/codes/olitracking_mapping/docs/triggers.md), which focus on server instructions, **Events** are used for high-level business analytics in Google Analytics 4.

---

## 🧭 Behavior Events (`GA4 Events`)
Events triggered via the `window.trackTrackerEvent(eventName, params)` utility. All events now include the exact `trigger` (intent) to correlate behavior with API usage.

| Event | Description | Context |
| :--- | :--- | :--- |
| `search_player` | Successful player lookup. Includes `tab` and `trigger`. | Dashboard (Today/Season/Compare) |
| `overlay_open` | Initial load of the OBS/TikTok overlay. Includes `platform` and `trigger`. | Streamer Overlay |
| `overlay_lockdown` | System triggered a self-throttling cooldown (503). Includes `status` and `trigger`. | OBS Overlay |
| `overlay_sync_error` | Communication failure with the stats service. Includes `message` and `trigger`. | OBS Overlay |

---

## 🔬 Event Mapping Logic
The `analytics.js` component wraps GA4 `gtag` and ensures data privacy and integrity. Local development environments are in **Silent Mode** to prevent data pollution.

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
