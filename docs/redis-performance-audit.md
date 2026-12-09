# Redis Performance Audit (V4.1)

## 1. Intelligence Summary (The "Redis Tax")

Every command sent to Redis (Vercel KV/Upstash) contributes to the "Redis Tax" — latency on serverless lambdas and API consumption limits. Our architecture prioritizes **Minimalism** and **Single-Round-Trip** logic.

### Efficiency Baseline

| Metric | Status | Note |
| :--- | :--- | :--- |
| **Idle Heartbeats** | 1 command | `ZADD` only. |
| **Dashboard Poll** | 5 commands | `HGETALL` (x3), `SMEMBERS`, `LRANGE`. |
| **Scrape Write** | 3-5 commands | `HINCRBY` (x2), `SADD`, `EXPIRE`. |

---

## 2. Command Inventory

The current codebase utilizes a diverse set of Redis data structures to balance speed and queryability.

| Command | Frequency | Usage Context | Performance Risk |
| :--- | :--- | :--- | :--- |
| **`HINCRBY`** | High | Scrape telemetry (Hourly/Daily/Totals). | Low (Atomic). |
| **`ZADD`** | High | Concurrency window, Tracked Players list. | Moderate (Set size matters). |
| **`HGETALL`** | Moderate | Admin Dashboard, Config loading. | **High** (O(N) data transfer). |
| **`SMEMBERS`** | Low | Active player lists (Daily Scrape logs). | Moderate (Set size). |
| **`LRANGE`** | Low | Error log buffers. | Low (Capped at 5). |
| **`SCAN`** | Critical | Seasonal Reset, Telemetry Wipe. | **High** (Complexity O(N)). |
| **`EXPIRE`** | Low | Key TTL management. | Negligible. |

---

## 3. Key Schema & TTL Architecture

We use a prefix-based segmentation strategy to ensure clean data separation.

| Namespace | Key Pattern | Type | TTL | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| **Telemetry** | `stats:v2:data:YYYY-MM-DD` | Hash | 48h | Hourly scrape/error metrics. |
| **Totals** | `stats:v2:totals` | Hash | Persistent | Cumulative daily scrape totals. |
| **Concurrency** | `stats:v2:concurrency` | Sorted Set | Sliding | Real-time session tracking. |
| **Tracked Players** | `stats:v2:tracked_players` | Sorted Set | Persistent | The "Automated Sync" active list. |
| **Cache** | `player:cache:username` | JSON String | — | *Removed V6.3 — hit rate below break-even for polling intervals.* |
| **Stats** | `player:stats:username` | JSON String | Persistent | Seasonal history and peak data. |
| **Config** | `config:overlay` | Hash | Persistent | Deployment-wide settings. |

---

## 4. Operational Flow Analysis

### 4.1. The "Heartbeat" Flow (Overlay Sync)

Executed by every active overlay instance based on specific refresh intervals.

1. **Handshake**: `recordOverlayActivity(id, platform)`
    - `ZADD stats:v2:concurrency [timestamp] [id:platform]`
    - *(Probabilistic 20%)* `ZREMRANGEBYSCORE` to prune sessions older than 300s.
2. **Verification**:
    - `ZSCORE stats:v2:tracked_players [username]` (Passive read).

### 4.2. The "Administration" Flow (Dashboard Refresh)

Currently, the Dashboard consolidation is the most command-heavy part of the telemetry.

1. **Aggregation**: `getAllStats()`
    - `HGETALL stats:v2:data:YYYY-MM-DD` (Today)
    - `HGETALL stats:v2:data:YYYY-MM-DD` (Yesterday)
    - `HGETALL stats:v2:totals`
    - `SMEMBERS stats:v2:active:YYYY-MM-DD`
    - `LRANGE stats:v2:recent_errors 0 4`
    - `ZCOUNT` (Total Concurrency)
    - `ZRANGE` (Tracked Players)
2. **Config**: `getOverlayConfig()`
    - `HGETALL config:overlay`

### 4.3. The "Scrape" Flow (Persistence)

Triggered when the scraper successfully fetches data.

1. **Counters**: `recordScrape()`
    - `HINCRBY [hourly/daily field]`
    - `HINCRBY [totals field]`
2. **Activation**: `SADD stats:v2:active:YYYY-MM-DD [username]`
3. **Persistence**: `saveStats(username, stats)`
    - `kv.set player:stats:username [JSON]`

### 4.4. Telemetry Kill-Switch (`TELEMETRY_ENABLED`)

Set `TELEMETRY_ENABLED=false` in the Vercel environment to skip the admin-only counters written by `recordDataFetch` (`HINCRBY` hourly/daily/playerScrapes, `SADD active`, `EXPIRE`). This saves ~5-6 commands per fetch. Default is enabled (any value other than `false`).

- **Unaffected:** `recordError` (feeds the Lockdown), `recordOverlayActivity` (concurrency throttling), tracked players.
- **Admin Dashboard impact:** hourly chart, 48h averages and the "active today" list stay empty while disabled.
- **Lockdown:** `SecurityService` reads errors via `getRecentErrors()` (1 `LRANGE`) instead of `getAllStats()` (11 commands), regardless of the flag.

---

## 5. Critical Optimization Analysis (V4.1 Implementation Status)

### A. Consolidating `getAllStats` (Dashboard View) - [COMPLETED]

- **Implementation**: Replaced multiple parallel requests with a single **Redis Pipeline** via HTTP.
- **Impact**: All telemetry data (Today, Yesterday, Totals, Active Players, Errors, Concurrency) now fetches in **1 Round-Trip**.
- **Self-Healing**: Added "On-Demand Sync" to update historical totals only when a discrepancy is detected during the dashboard view.

### B. Heartbeat Jitter & Concurrency Audit - [COMPLETED]

- **Implementation**: Removed `ZREMRANGEBYSCORE` cleanup from the `recordOverlayActivity` path.
- **Backgrounding**: The cleanup is now piggybacked on the `getAllStats` pipeline, ensuring heartbeats remain "Write-Only" and ultra-fast.

### C. Unified Telemetry Increment - [COMPLETED]

- **Implementation**: Eliminated the redundant `HINCRBY` for daily totals in `recordScrape`.
- **Logic**: Today's total is now derived by summing the fields of the hourly hash in `getAllStats`.
- **Tax Reduction**: Redução de **50% nos comandos de escrita** por scrape.

### D. Overlay Config Cache - [UPDATED V6.3]

- **Implementation**: Server-RAM cache for config lookups, TTL increased from 60s to **5 minutes** (`CONFIG.CACHE.ADMIN_CONFIG_CACHE_TTL`).
- **Rationale**: Serverless instances benefit from longer TTL when warm. Write-invalidation on admin save ensures emergency changes (e.g. hibernation) take effect immediately.
- **Consistency**: The cache is automatically invalidated when a user updates settings via the Admin UI.

### E. Leaderboard Warm-Instance RAM Cache

- **Implementation**: Server-RAM cache for leaderboard snapshots (`leaderboard` / `leaderboard:reload`), refreshed from Vercel KV on warm serverless instances after **5 minutes** (`CONFIG.CACHE.LEADERBOARD_RAM_TTL`).
- **Rationale**: Prevents warm instances from serving stale cold-start snapshots during long streaming sessions while bounding Redis cost to at most 1 `GET` per 5 minutes per active warm instance (`lastStorageSyncTime` tracks sync attempts, not payload timestamp, so cron delays or transient KV errors back off for a full TTL window without read loops).
- **Concurrency & Resilience**: Concurrent reads during reload share a single in-flight promise (`_loadPromise`); KV errors or empty responses preserve the existing in-memory snapshot and never trigger background scraping.

---

> [!IMPORTANT]
> The **"Zero-Redis Tax" Architecture (V4.1)** is now fully operational. Command consumption has been minimized for high-frequency events (Heartbeats/Scrapes) while maintaining data integrity via on-demand consolidation.
