# 🎮 Nikov Tracker (Premium Fortnite ELO Engine)

**The most advanced ELO tracking ecosystem for competitive Fortnite.** Nikov Tracker isn't just a simple stats viewer—it's a high-precision analytics engine that solves data gaps, predicts rank movements, and provides a stunning, premium experience for streamers and leaderboard grinders.

✨ *Totally vibe-coded with [Antigravity](https://github.com/google-deepmind/antigravity).*

[![Vercel Deployment](https://img.shields.io/badge/Deploy-Vercel-black?style=for-the-badge&logo=vercel)](https://vercel.com)
[![Node.js](https://img.shields.io/badge/Node.js-22+-6ea762?style=for-the-badge&logo=node.js)](https://nodejs.org)
[![Fortnite](https://img.shields.io/badge/Fortnite-Ranked-7c3aed?style=for-the-badge&logo=fortnite)](https://olitracker.com)

---

## ✨ 1. The Premium Experience (Sales Pitch)

### 🚀 Data Sourcing & Augmentation
Nikov Tracker is an **Intelligent Proxy Engine**. It does not own the original player database; instead, it maps and enhances raw match history data extracted from the official **Oli Tracker** public profiles. By acting as a specialized middleware, we:
*   Sanitize raw data into logical daily sessions.
*   Recalculate ELO deltas that are often hidden or grouped at the source.
*   Normalize global stats to a single UTC baseline for fair competitive comparison.

### 🎭 Visual Excellence
*   **Modern Glassmorphism**: A sleek, dark-mode interface built with Vanilla CSS variables—no heavy frameworks, just pure performance and aesthetics.
*   **Elite Typography**: Using Google Fonts *Outfit* for a premium, tech-focused visual hierarchy.
*   **Dynamic Micro-Animations**: Pulsing loading states, glowing orbs, and smooth transitions that make the app feel alive.

### 📊 Deep Analytics & "The Wow Factor"
*   **Daily ELO Gain**: Our primary metric. See exactly how many points you've earned/lost since the UTC reset.
*   **Evolution Charts**: Interactive **Chart.js** graphs that visualize your ELO journey and trends across multiple days.
*   **Hyper-Detailed Player Cards**: Not just numbers—every session block includes **Wins**, **WinRate**, **Total Kills**, **Average Kills**, and **Outlived** performance metrics.
*   **Direct OBS Overlay**: A specialized HUD for streamers that calculates "Next Rank" ELO distance and "Lead" gap over rivals in real-time.

### 🔍 Search & Recommendation Intelligence
*   **Top 100 Integration**: Suggestions pulled directly from the **Vercel KV (Redis)** cache of the current Unreal top 100.
*   **Favorites (★) & History**: Instant access to your most-tracked players (saved locally in LocalStorage).
*   **Seasonal Records**: Track your **Average Daily Gain**, **All-time Peak ELO**, and a **30-day ELO history** snapshot for long-term progression analysis.

---

## ⚙️ 2. The Developer Bible (Engineering Rules)

This section documents the immutably coded rules that govern the Nikov Tracker architecture.

### 🛡️ Layered Caching & TTLs (The Freshness Model)
Nikov Tracker uses a **Triple-Throttled Architecture** to balance ultra-fast UI responses with long-term IP reputation safety.

#### 💾 The Caching Matrix
| Layer | Location | TTL | Key | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| **L1: Browser** | `localStorage` | **30s** | `cache_{user}` | Instant UI state during tab switching. |
| **L2: RAM** | Server Node Memory | **7s - 30s** | `{user}` | High-concurrency protection within a single worker. |
| **L3: Shared** | Vercel KV (Redis) | **30s** | `player:cache:{user}` | Persistence across all serverless instances. |

> [!NOTE]
> **TTL Exceptions:** Admin requests always bypass L2/L3 (TTL=0). Overlay requests use a strict 30s L2 TTL to enforce stealth gaps.

#### 🔄 Data Flow & Request Lifecycle
When you trigger a search or a "Wake" event, the system orchestrates a high-speed traversal through our caching layers:

1.  **L1 - Browser (LocalStorage)**: The app checks if it has cached a response within the last **30 seconds**. If found, it renders instantly (0ms), providing a "lag-free" user experience.
2.  **L2 - Server RAM (The "Leap" Protection)**: If L1 misses, the request hits the server (Vercel). We check the local execution RAM to see if the same player was requested in the last **7 seconds**. This prevents "Request Storms" where multiple simultaneous F5s trigger redundant scrapes.
3.  **L3 - Shared Redis (Vercel KV)**: If not in RAM, we query the Global Redis store. It holds data for **30 seconds**, synchronizing users and regions across all serverless instances.
4.  **Origin (Scraper Engine v4)**: If all caches miss, the Scraper visits the source (Oli Tracker) and reconstructs ELO deltas with high precision.
5.  **Multi-Layer Backfill**: Upon retrieval, the system "stamps" all layers: it updates Redis (L3), injects the data into RAM (L2), and sends it to the browser (L1) for future instant access.

> [!TIP]
> **Atomic Invalidation**: Clicking the **History Radar** icon triggers a simultaneous wipe of all 3 cache layers. This ensures that seasonal tracking status is reflected globally and instantly across any device.

```mermaid
graph TD
    A[User Request] --> B{L1: Browser Cache?}
    B -- Yes (<30s) --> C[Render UI]
    B -- No / Sync --> D[Server API]
    D --> E{L2: RAM Cache?}
    E -- Yes (<7s) --> F[Return Data]
    E -- No --> G{L3: Shared Redis?}
    G -- Yes (<30s) --> H[Backfill RAM + Return]
    G -- No --> I[Scraper Engine]
    I --> J[Update Redis + RAM + Browser]
```

### 🔄 Smart Hybrid Polling (Reactive Refresh)
The system uses a sophisticated polling strategy to keep data fresh without overwhelming the server:
*   **Visibility Guard**: Auto-refresh (7 minutes) **pauses** if the browser tab is hidden to save IP reputation and resources.
*   **Active Wake (L1.5 Cache)**: When you focus the tab after it's been in the background, the system checks the age of the current data.
    *   **< 60s old**: Do nothing (Data is still fresh).
    *   **> 60s old**: Trigger a **Visible Sync** (Skeletons shown). This confirms to the user that the engine is active and re-fetching the latest state.
*   **Background Heartbeat**: If you stay on the tab, a **Silent Sync** (Background) happens every 7 minutes to keep the UI up-to-date without flickering.
*   **Atomic Promise Sharing**: Multiple simultaneous requests for the same player share a single scraper instance to prevent "Request Storms."

### 🧠 The "Delta Reconstruction" Algorithm
Standard trackers often fail by grouping matches (showing "+0 ELO"). Our logic scans match history chronologically, identifies **Hidden Deltas**, and **backfills missing ELO changes** into grouped rows for 99% accuracy.

### 🚦 Auto-Lockdown (Circuit Breaker)
If the scraper detects a **403/429** response from the source, the system enters **Lockdown Mode**, pausing all scraping for a cooldown period (default 15m) to protect the server's IP.

### 🌊 Dynamic Concurrency Throttling (The Multiplier Valve)
To prevent IP rate-limiting during high-traffic streaming sessions, Nikov Tracker implements a **Real-time Scaling Engine**:
*   **Active Monitoring**: The server tracks unique concurrent overlay sessions in a sliding 120s window.
*   **Soft Scaling**: If >1 player is online, the refresh interval is automatically multiplied by a factor of **0.4x per extra player** (e.g., 2 players = 1.40x slower, 3 players = 1.80x slower).
*   **Memory Optimized**: Uses a 120s local cache for concurrency counts to minimize Redis command overhead while maintaining safety.

### 💾 Persistent Session Memory (Historical Analytics)
We go beyond volatile memory by syncing "Finalized Days" to **Vercel KV (Redis)**:
*   **Seasonal Averages**: Calculates real historical gain averages, not just estimates.
*   **Peak Tracking**: Automatically records and persists your highest ELO achievement of the season.
*   **30-Day Roll-up**: Keeps a compact telemetry log of your last month for historical charts.

---

## 📡 3. API Reference (Technical Documentation)

The Nikov Tracker backend serves as a high-security proxy for ELO data.

### 🔓 Public Endpoints

#### `GET /api/elo/:username`
The main data pipeline for ELO progression.
*   **Parameters**:
    *   `:username` (URL): The Epic Games username to track.
    *   `source` (Query): The origin of the request (`web`, `overlay`, `compare`, `admin`).
    *   `key` (Query): **Required** if `source=overlay`. Must match the HMAC signature generated for the user.
*   **Returns**: `JSON` object containing:
    *   `days`: Array of session objects (Net Gain, Wins/WR, Kills, Match Detail).
    *   `progression`: Time-series data for Chart.js.
    *   `nextRank` & `leadRank`: Predictive ELO milestones.
    *   `seasonal`: Persistent stats (Peak, Avg Gain, 30d History).

#### `GET /api/top-players`
Provides search suggestions from the global Unreal leaderboard.
*   **Returns**: `Array<string>` of the current Top 100 usernames.

---

### 🛡️ Admin & System Endpoints
Requires authentication via the `x-master-key` header (linked to `ADMIN_SECRET`).

#### `GET /api/admin/stats`
Retrieves live telemetry and health data.
*   **Returns**: 
    *   `hitsBySource`: Breakdown of traffic (e.g., Overlay vs Web).
    *   `scrapeStats`: Total successful hits vs. 403/429 errors.
    *   `circuitBreaker`: Current lockdown status and cooldown remaining.

#### `POST /api/admin/update-config`
Updates the "Dynamic Valve" (polling intervals) without a server restart.
*   **Body**: `{ "overlay": { "minRefresh": 50000, "maxRefresh": 100000, ... } }`

#### `GET /api/admin/refresh-leaderboard`
Triggered by **Vercel Cron** to sync the Redis (KV) cache.
*   **Action**: Scrapes the top 1,000 players from the source and persists them to Redis.

---

## 🛠️ Stack Summary
*   **Backend**: Node.js + Express (Serverless)
*   **Persistence**: Vercel KV (Redis)
*   **Scraper**: `got-scraping v4` (Fingerprint/JA3 Rotation)
*   **UI**: Vanilla JS (ES Modules) + Chart.js
*   **Insights**: Vercel Speed Insights

---

<p align="center">
  Built with 💜 for the Fortnite Competitive Community por <strong>Nikov</strong><br>
  <em>Vibe coded with Antigravity 🚀</em>
</p>
