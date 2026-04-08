# Identity & Access Architecture (Senior Framework V4.1)

This document outlines the architectural implementation of the Nikov Tracker authentication system, which replaces legacy IP-blocking with a professional, multi-layered access model.

## 1. Overview
The system provides a symbiotic authorization ecosystem designed for high security and streamer reliability:
1.  **Modern Auth**: JWT-based session management for Team Admins and registered Players.
2.  **God Mode (Master Bypass)**: A persistent, emergency access route via `ADMIN_SECRET`.
3.  **Legacy HMAC Layer**: Specialized signature-based access for OBS overlays.

## 2. Authentication Layers

### A. Modern JWT (Session) Layer
- **Standard**: JSON Web Tokens (JWT) signed with `JWT_SECRET`.
- **Session Duration**:
    - **Browser**: 30 days (`SESSION_DURATION` in `AuthController`).
    - **Overlays/API**: 365 days (Tokens are signed for **one year** in `AuthController.login` to ensure OBS overlays do not log out mid-stream).
- **Security**: 
    - Cookies are `httpOnly`, `secure`, and `sameSite: strict`.
- **Hashing**: Passwords use **bcryptjs** with 12 salt rounds.

### B. God Mode & Automation Keys
- **Master Key**: The `ADMIN_SECRET` environment variable acts as a "Golden Key". Appending `?key=YOUR_SECRET` identifies the user as `root_admin`.
- **Internal Key**: The `INTERNAL_KEY` is specifically authorized for **System-to-System** automations (e.g., Cron-Jobs.org, GitHub Actions).
    - **Authorized Path**: `/api/admin/refresh-leaderboard` accepts the `INTERNAL_KEY` as a valid authorization fallback.
    - **Benefit**: Decouples human admin passwords from machine automations.

## 3. Redirection & Identity Flow
Each access account is linked to a `playerName` (Fortnite nickname) to enable "Smart Landing".

1.  **Linked Player**: Accounts with role `player` have a designated nickname.
2.  **Login Sync**: After a successful login, the system detects the role:
    *   **Admin**: Redirects directly to `/admin`.
    *   **Player**: Redirects to `/?name=PlayerName`.
3.  **Auto-Tracking**: The Home page picks up the `name` parameter, populates the search, and triggers an immediate lookup.

## 4. Overlay Authorization Model (OBS Security)
Overlays are sensitive; the tracking controller enforces a **3-Layer Gate** to prevent unauthorized data snooping:

| Layer | Identification | Access Scope |
| :--- | :--- | :--- |
| **Admin** | `role: 'admin'` | **Full Access**: Can track any player in any overlay. |
| **Player** | `role: 'player'` | **Self-Only**: Access is blocked if the URL name doesn't match their `playerName`. |
| **Legacy** | `HMAC Signature` | **Authorized Link**: Access granted via valid `?key=` (for old OBS links). |

### Security Guard (URL Hopping)
If a regular user (`player`) attempts to access another player's overlay, the `PlayerController` logs a `[Security] 🚫 Unauthorized access attempt` and blocks the request.

## 5. Uniqueness Guard (Fortnite Identity)
To prevent fragmented tracking and account dual-linkage, the system enforces a strict **Uniqueness Policy** for the `playerName` field.

- **Global Uniqueness**: No two user accounts can share the same Fortnite Name (case-insensitive).
- **Validation Sequence**:
    1.  `_isPlayerNameTaken` scans all active accounts in the `auth:users` KV Store.
    2.  If a match is found, the operation returns a `400 Bad Request`.
- **Self-Update Protection**: Users (or admins) can update their own account data without being blocked by their own existing `playerName`.

## 6. Persistence & Performance
- **Storage**: User data lives in **Vercel KV (Redis)** under the `auth:users` hash.
- **Efficiency**: All authorization checks are O(1) for sessions and O(N) for uniqueness checks (N = total users), ensuring high performance.
- **IP Protection**: Legacy IP-blocking remains available as a secondary fallback if needed.

## 7. Security UI (Standardization)
The "Change Access Password" modal has been modernized and unified with the project's glassmorphism design system:
- **Unified Styles**: Uses `modal.css` instead of legacy inline rules.
- **Accessibility**: Includes a dedicated "Close" [x] button and proper ARIA-like structural semantics.
- **Atomic Components**: Leverages `btn-action`, `modal-input`, and `input-block` for a consistent premium feel.

---
*Elevating system resilience through architectural excellence. | Resilience Patch V4.1*
