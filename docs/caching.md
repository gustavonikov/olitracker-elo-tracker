# 🛡️ Layered Caching & TTLs (The Freshness Model)

The Nikov Tracker uses a **Triple-Throttled Architecture** to ensure ultra-fast UI responses while maintaining long-term IP reputation safety.

---

## 💾 The Caching Matrix

| Layer | Location | TTL | Key | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| **L1: Browser** | `localStorage` | **30s** | `cache_{user}` | Instant UI state for tab switching. |
| **L2: RAM** | Server Node Memory | **7s - 30s** | `{user}` | High-concurrency protection within a single worker. |
| **L3: Shared** | Vercel KV (Redis) | **30s** | `player:cache:{user}` | Persistence across all serverless instances. |

### 🛠️ Invalidation Rules
-   **Admin Bypass**: Admin requests always use `TTL=0`, forcing a fresh scrape.
-   **Overlay Mode**: Overlay requests use a strict **30s L2 TTL** to enforce stealth gaps and protect server reputation.
-   **History Radar (Cron-Master)**: To minimize Redis costs ("Zero-Redis Tax"), match history **writes** are strictly restricted to the background `cron` process. Organic search lookups and Overlays are Read-Only for the SQL/Redis archival.
-   **Radar Activation**: Clicking the **History Radar** icon triggers an **Atomic Invalidation** across all 3 layers and a manual state save.

---

## 🔄 Data Request Lifecycle

When a request is initiated, the system follows this journey:

1.  **L1 - Browser Check**:
    -   Examines `localStorage`. If data is within the 30s TTL, it renders instantly (0ms).
    -   **Exception**: Background syncs bypass L1 to ensure the latest state is fetched.

2.  **L2 - Server RAM Check**:
    -   The request hits the Vercel server. We check the local execution context memory for a recent (7s) entry.
    -   Protects the scraper from **"Request Storms"** (multiple concurrent refreshes from different users/tabs).

3.  **L3 - Shared Redis Check**:
    -   If not in RAM, we query the **Global Redis** store.
    -   Holds data for 30s, synchronizing users and regions across all worker instances.

4.  **Scraper Engine v4 (Origin)**:
    -   If all caches miss, the Scraper visits the source (Oli Tracker).
    -   Reconstructs ELO deltas with 99% accuracy.

5.  **Multi-Layer Backfill**:
    -   Upon return, the system "stamps" all layers: it updates Redis (L3), injects the data into RAM (L2), and sends it to the browser (L1).

---

## ☀️ Smart Hybrid Polling (Reactive Refresh)

| Condition | Action | Metadata |
| :--- | :--- | :--- |
| **Tab Unfocused** | No Requests | Saves server overhead. |
| **Active Wake (< 60s)** | No Action | Prevents UI flicker for quick tab switches. |
| **Active Wake (> 60s)** | **Visible Sync** | Displays skeletons to confirm UI reactivity. |
| **Active Focus** | **Silent Sync** | Background update every 7 minutes. |

---

## 🧠 The "Delta Reconstruction" Algorithm

Standard trackers often fail by grouping matches (showing "+0 ELO"). Our logic scans match history chronologically, identifies **Hidden Deltas**, and **backfills missing ELO changes** into grouped rows.
