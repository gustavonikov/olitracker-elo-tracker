# Runbook: Admin User Seed

## When to Use

Run this script when setting up a new local or staging environment where the `nikov` admin user does not yet exist in Redis.

> This script is **local-only**. In production, the Redis database is shared and the admin user already exists — do not run this against production KV.

## Prerequisites

- `.env` file configured with valid `KV_REST_API_URL`, `KV_REST_API_TOKEN`, and `ADMIN_SECRET`
- Dependencies installed (`npm install`)

## How to Run

```bash
node scripts/seed-admin.js
```

## What It Does

1. Reads `ADMIN_SECRET` from environment
2. Checks if the `nikov` user exists in `auth:users` (Redis HASH)
3. If absent — creates the admin user with `playerName: 'nikov 暁'` and `role: 'admin'`
4. Exits cleanly (`process.exit(0)`) on success, `process.exit(1)` on error

## Idempotency

Safe to run multiple times — the underlying `seedAdmin()` skips creation if the user already exists.

## Notes

- The `ADMIN_SECRET` env var becomes the initial password for the `nikov` account
- After first login, change the password via the dashboard (Account Settings)
- This script was extracted from `server.js` boot sequence to prevent unnecessary Redis reads on every Vercel cold start
