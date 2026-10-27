# 🛡️ Layered Caching & TTLs (The Freshness Model)

The Nikov Tracker uses a **Triple-Throttled Architecture** to ensure ultra-fast UI responses while maintaining long-term IP reputation safety.

---

## 💾 The Caching Matrix

| Layer | Location | TTL | Key | Purpose |
| --- | --- | --- | --- | --- |
| **L1: Browser** | `localStorage` | **30s** | `cache_{user}` (or `cache_{user}:reload`) | Instant UI state for tab switching. |
| **L2: RAM** | Server Node Memory | **7s - 30s** | `{user}` (or `{user}:reload`) | High-concurrency protection within a single worker. |

### 🛠️ Invalidation Rules

- **Admin Bypass**: Admin requests always use `TTL=0`, forcing a fresh scrape.
- **Overlay Mode**: Overlay requests use a strict **30s L2 TTL** to enforce stealth gaps and protect server reputation.
- **Ranked Modes**: Non-BR modes (e.g. `reload`) namespace L1 and L2 keys (`{user}:reload`) to isolate memory and prevent cache collisions between game modes.
- **Account-Linked History Sync**: To minimize Redis costs ("Zero-Redis Tax"), match history **writes** are strictly restricted to the background `cron` process. Tracking is automatically enabled for all registered accounts.

---

## 🔄 Data Request Lifecycle

When a request is initiated, the system follows this journey:

1. **L1 - Browser Check**:
    - Examines `localStorage`. If data is within the 30s TTL, it renders instantly (0ms).
    - **Exception**: Background syncs bypass L1 to ensure the latest state is fetched.

2. **L2 - Server RAM Check**:
    - The request hits the Vercel server. We check the local execution context memory for a recent (7s) entry.
    - Protects the scraper from **"Request Storms"** (multiple concurrent refreshes from different users/tabs).

3. **Scraper Engine (Origin)**:
    - If all caches miss, fetches fresh data from the Oli Tracker API.
    - Reconstructs ELO deltas with 99% accuracy.

4. **Cache Backfill**:
    - Upon return, updates RAM (L2) and sends data to the browser (L1).
    - > **Note (V6.3):** The L3 Redis shared cache (`player:cache:*`) was removed after analysis showed the hit rate (~20-30%) was below the 40% break-even threshold for the current polling intervals.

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
