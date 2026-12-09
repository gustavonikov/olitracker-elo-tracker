# Redis Interaction & Telemetry Audit (Nikow Tracker)

## 1. Overview

This document maps all Redis (Vercel KV / Upstash) interactions within the application. The goal is to identify high-traffic commands and keys to optimize API consumption and costs.

## 2. Command Frequency & Logic

Based on telemetry analysis, the following commands are the most used:

| Command | Usage Context | Files |
| :--- | :--- | :--- |
| **`HGETALL`** | Admin Dashboard state (Telemetry V2 Consolidation), Config Loading | `statsService.js`, `adminService.js` |
| **`HINCRBY`** | Scrape & Error counters (Hourly/Daily buckets) | `statsService.js` |
| **`GET` / `SET`** | Scraper Cache, Player Stats, Leaderboard Snapshot | `playerService.js`, `playerStatsService.js`, `leaderboardService.js` |
| **`ZADD` / `ZCOUNT`** | Real-time Overlay Concurrency Window | `statsService.js` |
| **`SMEMBERS` / `SADD`** | Daily Unique Player tracking | `statsService.js` |
| **`LPUSH` / `LRANGE`** | Recent Error Log buffer | `statsService.js` |

## 3. Key Mapping

### 3.1. Telemetry & Analytics (`statsService.js`)

- **`stats:v2:data:YYYY-MM-DD`** (Hash): Stores hourly scrape/error counts.
  - *Fields:* `H:HH:src:method` (Scrapes), `E:HH:code` (Errors).
  - *Expiration:* 48 hours.
- **`stats:v2:totals`** (Hash): Stores persistent daily totals for the "Avg/Day" metric.
  - *Fields:* `YYYY-MM-DD`.
- **`stats:v2:active:YYYY-MM-DD`** (Set): Tracks unique player identifiers active on a specific day.
  - *Expiration:* 48 hours.
- **`stats:v2:recent_errors`** (List): A capped list (last 5) of critical errors (403/429).
- **`stats:v2:concurrency`** (Sorted Set): Sliding window (300s) of active overlay sessions.
  - *Score:* Timestamp (ms).
  - *Member:* `identifier:platform`.

### 3.2. Player & History Services

- **`player:cache:username`** ~~(String/JSON): Scraper result cache shared across lambdas.~~ — **Removed V6.3** (write-side was never implemented; GET hit rate below break-even for polling intervals).
- **`player:stats:{username}`** (String/JSON): Persistent ELO gains and daily history for the **active season**.
  - *Root fields:* `totalGain`, `activeDays`, `peak: {value, date}`, `peakWinRate: {pct, wins, date}`, `history[]`, `lastUpdate`.
  - *History entry fields:* `{ date, gain, matches, wins, rank, timestamp, endElo }`.
  - `wins` and `rank` are `null` for entries persisted before the Win Rate feature (graceful degradation — excluded from averages, display as N/A).
  - `endElo` is the confirmed ELO at end of day (`days[1].currentElo` from API). Used as **ELO Day Bridge**: the next fetch reads `history.find(d => d.date === dayBeforeYesterday)?.endElo` to compute the delta of yesterday's oldest match. Entries persisted before this feature have `endElo: null` (no impact — bridge degrades to `change=0` gracefully).
  - `Today` label is explicitly blocked from persistence; only completed days are saved.
- **`player:stats:{suffix}:{username}`** (String/JSON): **Archived season** snapshot. Same shape as active key.
  - Created by `archiveSeason(suffix)` which renames all active `player:stats:{username}` keys.
  - Suffix convention: `{chapter}{season}` e.g. `c7s2`. Only letters, numbers, and hyphens allowed.
  - After archiving, `archiveSeason` initializes fresh empty `player:stats:{username}` keys for all tracked players.
  - Read by `migratePlayerData` (migrates all archived seasons on nick change) and `deletePlayerData` (wipes all archived seasons on player removal).
  - *Retention:* No TTL — retained indefinitely for historical reference. Admin-initiated only.
- **`stats:v2:tracked_players`** (Sorted Set): The automated sync list (Tracked players).
  - *Score:* Registration or activity timestamp.
  - *Member:* `username`.

### 3.3. Application State & Config

- **`leaderboard`** (String/JSON): Cache of the official Battle Royale Top 500 players (loaded into server RAM on cold start and reloaded on warm instances every 5 minutes via `CONFIG.CACHE.LEADERBOARD_RAM_TTL`).
- **`leaderboard:reload`** (String/JSON): Cache of the official Ranked Reload Top 500 players (same 5-minute warm-instance RAM reload via `CONFIG.CACHE.LEADERBOARD_RAM_TTL`).
- **`config:overlay`** (Hash): Dynamic runtime settings (Refresh rates, Allowlist).

## 4. Interaction Flows

### Flow A: Scrape Lifecycle

1. **Request Initiated**: `statsService.recordDataFetch(...)` sets `HINCRBY` for the hour and day.
2. **Telemetry Sync**: `UserService` automatically adds player to the sync set via `statsService.recordTrackedPlayer(...)` during account creation/update.
3. **Persistence**: `playerStatsService.saveStats(...)` commits history via `SET`.

### Flow B: Admin Dashboard View

1. **Summary Cards**: `getAllStats()` calls `HGETALL` for Today, Yesterday, and Totals.
2. **Concurrency**: `getActiveConcurrencyCount()` calls `ZCOUNT`.
3. **Table Buffers**: `SMEMBERS` and `LRANGE` fetch active players and recent errors.

### Flow C: Overlay Heartbeat

1. **Ping**: `recordOverlayActivity(...)` performs `ZADD`.
2. **Cleanup**: Randomly (20% prob) performs `ZREMRANGEBYSCORE` to prune old sessions.

---
*Created on 2026-04-06 as part of the Optimization Audit.*
