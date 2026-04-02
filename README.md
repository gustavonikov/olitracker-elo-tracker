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

---

## ⚙️ 2. The Developer Bible (Engineering Rules)

This section documents the immutably coded rules that govern the Nikov Tracker architecture.

### 🛡️ Layered Caching & TTLs (The Freshness Model)
*   **Standard Lookup (`TTL = 7s`)**: Human-optimized. **Instantaneous response** with no safety delays, ensuring a snappy search experience.
*   **Overlay Mode (`TTL = 30s`)**: Bot-optimized. Implements the **Stealth Sequencer** (random 12-22s jittered delay between scrapes) to maintain long-term server reputation.

### 🔄 Smart Hybrid Polling (Reactive Refresh)
*   **Visibility Guard**: Auto-refresh (7 minutes) **pauses** if the browser tab is hidden to save IP reputation.
*   **Stale Catch-up**: Triggers an **instant re-sync** when the tab becomes focused if data is stale, bypassing any stealth gaps for the active user.
*   **Atomic Promise Sharing**: Multiple simultaneous requests for the same player share a single scraper instance to prevent "Request Storms."

### 🧠 The "Delta Reconstruction" Algorithm
Standard trackers often fail by grouping matches (showing "+0 ELO"). Our logic scans match history chronologically, identifies **Hidden Deltas**, and **backfills missing ELO changes** into grouped rows for 99% accuracy.

### 🚦 Auto-Lockdown (Circuit Breaker)
If the scraper detects a **403/429** response from the source, the system enters **Lockdown Mode**, pausing all scraping for a cooldown period (default 15m) to protect the server's IP.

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
