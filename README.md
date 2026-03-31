# 🎮 Nikov Tracker

**Level up your tracking.** Monitor your daily Fortnite rank and ELO progress with precision, elegance, and accuracy.

✨ *Totally vibe-coded with [Antigravity](https://github.com/google-deepmind/antigravity).*

[![Vercel Deployment](https://img.shields.io/badge/Deploy-Vercel-black?style=for-the-badge&logo=vercel)](https://vercel.com)
[![Node.js](https://img.shields.io/badge/Node.js-22+-6ea762?style=for-the-badge&logo=node.js)](https://nodejs.org)
[![Fortnite](https://img.shields.io/badge/Fortnite-Ranked-7c3aed?style=for-the-badge&logo=fortnite)](https://olitracker.com)

---

## ✨ Overview

**Nikov Tracker** is a premium web application designed for competitive Fortnite players who need more than just raw data. While most trackers present a cluttered view, Nikov Tracker aggregates scraping data from Oli Tracker to provide a clean, session-based breakdown of your performance.

### 🚀 Key Features

*   **⚡ Real-Time Tracking**: Instant scraping of Fortnite Ranked ELO through a robust Node.js backend.
*   **📊 Dynamic Progression Chart**: Visualizes your ELO journey across sessions using Chart.js.
*   **🎯 Intelligent Grouping**: Fixes common Oli Tracker bugs where grouped matches show zero or incorrect ELO changes.
*   **📈 Performance Metrics**: Track Total Kills, Average Kills, and "Outlived" counts per session.
*   **🎭 Glassmorphism UI**: A stunning, modern dark-mode interface built with Vanilla CSS for maximum performance.
*   **🏆 Comparison Dashboard**: Look up and compare multiple players simultaneously to track relative progress.
*   **🔄 Auto-Refresh**: Keeps your stats updated during live sessions without manual reloads.
*   **🕵️ Stealth Engine v4**: Built-in TLS Impersonation (JA3) and fingerprint rotation to bypass advanced bot detection.

---

## 🛠️ Tech Stack

| **Backend** | Node.js, Express, **Got-Scraping v4**, Cheerio |
| **Frontend** | Vanilla JS, CSS3, HTML5, Chart.js 4.x |
| **Stealth** | TLS Impersonation, Headers Fingerprinting |
| **Deployment** | Vercel (Serverless Functions) |

---

## 🚦 Getting Started

### Prerequisites

*   **Node.js** (v22 or higher recommended)
*   **npm** or **yarn**

### Installation

1.  **Clone the Repository**
    ```bash
    git clone https://github.com/gustavonikov/olitracker-elo-tracker.git
    cd olitracker-elo-tracker
    ```

2.  **Install Dependencies**
    ```bash
    npm install
    ```

3.  **Configure Environment**
    ```bash
    cp .env.example .env
    # Edit .env and add your SCRAPER_COOKIE if needed
    ```

4.  **Run Locally**
    ```bash
    npm run dev
    ```
    Visit `http://localhost:3000` to start tracking.

---

## 🔑 Environment Variables

To run the tracker safely across different environments (Localhost vs. Vercel), the following variables are supported (via `.env`):

| Variable | Description |
| :--- | :--- |
| `SCRAPER_COOKIE` | (Recommended) A fresh `cf_clearance` cookie from your browser to bypass initial Cloudflare challenges. |
| `KV_REST_API_URL` | Upstash/Vercel KV REST URL (Production Leaderboard Storage). |
| `KV_REST_API_TOKEN` | Upstash/Vercel KV REST Token. |
| `PORT` | Listening port (Default: 3000). |

---

## 📦 Deployment

This project is optimized for **Vercel**. 

1.  Push your code to GitHub.
2.  Connect your repository to Vercel.
3.  Vercel will automatically detect the `vercel.json` and configure the Node.js serverless functions.

---

## 🧠 Why Nikov Tracker?

### The "Grouped Match" Fix
Oli Tracker often groups consecutive matches, which can lead to confusing "+0 ELO" results or aggregated changes that don't reflect individual performance. **Nikov Tracker** implements a custom recalculation engine that:
1.  Analyzes the ELO delta between chronological match entries.
2.  Infers missing ELO changes in grouped sessions.
3.  Displays a "Live Session" estimate when data is still being processed by the underlying source.

---

## 🎨 UI Preview

*   **Modern Typography**: Using Google Fonts *Outfit* for a premium tech feel.
*   **Animated States**: Smooth transitions, glowing orbs, and pulsing loading states.
*   **Responsive**: Works flawlessly on Desktop, Tablets, and Mobile.

---

## 📜 License

Distributed under the MIT License. See `LICENSE` for more information (if applicable).

---

<p align="center">
  Built with 💜 for the Fortnite Competitive Community by <strong>Nikov</strong><br>
  <em>Vibe coded with Antigravity 🚀</em>
</p>
