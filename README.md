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
*   **Seasonal Records**: Track your **Average Daily Gain**, **All-time Peak ELO**, and a **long-term ELO history** snapshot for detailed progression analysis.

---

## ⚙️ 2. The Engineering Bible

This project follows strict architectural principles to ensure 99% data accuracy and system resilience.

### [🛡️ Layered Caching & Invalidation](docs/caching.md)
Explore our **Triple-Throttled Architecture** (Browser, RAM, Redis) and the **Account-linked automated sync** rules.

### [🔄 Smart Hybrid Polling (UX Wake)](docs/caching.md#☀️-smart-hybrid-polling-reactive-refresh)
Learn how we handle **Visibility Wakes**, **Silent Syncs**, and the **Stealth Sequencer** to preserve server reputation.

### [📡 API Reference & Telemetry](docs/api.md)
Detailed documentation of public endpoints, admin controls, and the **[Event & Trigger System](docs/events.md)**.

### [🧠 Delta Reconstruction](docs/caching.md#🧠-the-delta-reconstruction-algorithm)
How we backfill ELO data and solve the "Hidden Deltas" problem from raw Oli Tracker sources.

---

## 🛡️ 3. Security & Access Control

Nikov Tracker V5.0 implements a **Modular Selective Gateway** to ensure maximum privacy and streamer reliability:
*   **100% Private Dashboard**: The web interface is strictly gated behind JWT authentication. Anonymous visitors are redirected to the login portal.
*   **Hybrid Overlay Access**: Specialized endpoints support both modern JWT-based links and legacy HMAC signatures, ensuring existing streamer overlays remain functional during transitions.
*   **Observability**: Full telemetry integration for real-time error reporting and performance monitoring across all sources.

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
