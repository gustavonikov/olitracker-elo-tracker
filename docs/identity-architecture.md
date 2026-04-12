# Identity & Access Architecture (V6.0 — Oli API Edition)

This document outlines the architectural implementation of the Nikov Tracker authentication system, detailing the multi-layered security model, the hybrid selective gateway, and the professional "Always-Logged-In" UX.

## 1. Overview
The system provides a symbiotic authorization ecosystem designed for high security and streamer reliability:
1.  **Modern Auth**: JWT-based session management with **Rolling Sessions**.
2.  **Identity Isolation (V5.5)**: Proactive cache hygiene. The system explicitly wipes persistent player data from `localStorage` during logout to prevent cross-user state leakage on shared devices.
3.  **Strict Multi-Tenant (V5.4)**: Ownership-based security gating. Overlay signatures and UI tools are restricted to the **Profile Owner** or **Administrator**.
4.  **Double-Guard Validation**: Frontend re-validates server-provided ownership flags against the current active session before rendering sensitive UI components.
5.  **Global Auth Context**: Unified feature authorization (`hasOverlayPermission`) delivered via the identity handshake.
6.  **Optimistic Boot Sync**: Frontend handshake that grants immediate access based on account-level rights during page load.
4.  **Modular CORS**: Specialized policy for external platform compatibility (OBS/TikTok/Streamlabs).
5.  **God Mode (Admin Bypass)**: High-privilege role bypass for observability and management.

---

## 2. Authentication X-Ray (Technical Deep-Dive)

### A. Generation (The "Stamp")
Tokens are generated in `AuthController.login` upon successful credential verification.
-   **Structure**: JSON Web Tokens (JWT) signed with a server-side `JWT_SECRET`.
-   **Hardened Expiry**: Internal token expiry is set to **1 year** (`365d`) to ensure that static links (like OBS Browser Sources) do not disconnect mid-stream.

### B. Storage (The "Vault")
-   **Client-Side**: The token is stored in a cookie named `token`.
-   **Security Flags**: `httpOnly`, `secure`, and `sameSite: strict`.
-   **Server-Side**: Stateless. The server only trusts tokens with a valid cryptographic signature.

### C. Verification (The "Customs")
Implemented in `middlewares/auth.js`, following a strict hierarchy:
1.  **attemptAuthentication**: The engine that detects identity from Cookies, Headers, or Query strings.
2.  **optionalAuth**: Silent detector for non-blocking identity identification.
3.  **requireAuth**: Hard barrier for private site areas. Redirects HTML requests to `/login`.

---

## 3. Unified JWT Gateway (V6.0)

With the Oli API migration, the legacy `validateEloAccess` hybrid middleware has been **removed**. Both overlay and web search routes now use `requireAuth` exclusively.

### A. Web Search (`GET /api/search/:username`)
- **Strict Policy**: JWT session required (cookie or `Authorization: Bearer`).
- **No HMAC keys accepted**.

### B. Overlay (`GET /api/overlay/:username`)
- **JWT Policy**: Same `requireAuth` middleware.
- **OBS Support**: Accepts `?token=<jwt>` in query string (no cookie available in OBS browser sources).
- **365-day tokens**: Issued on login, ensuring OBS sources never disconnect mid-stream.

---

## 4. Modular CORS Policy
Implemented in `config/cors.js`, tailored for the streamer ecosystem.
-   **Origin: null**: Specifically enabled to support Browser Sources in **OBS, TikTok Studio, and Streamlabs**.
-   **Resilience**: Separated from core to allow dynamic whitelist updates.

---

## 5. God Mode (Admin Bypass)
Admins (`role === 'admin'`) possess specialized authorization bypasses:
-   **Observability**: Admins can track any player's overlay without being on the static whitelist.
-   **UI Sync**: Frontend `isOverlayAuthorized` state is automatically synchronized on login for Admins.

---

## 6. Rolling Sessions (Infinite UX)
To balance security with high-fidelity UX:
-   **Mechanism**: Every valid visit re-signs the JWT and issues a fresh cookie with a new **30-day** `maxAge`.
-   **Benefit**: Frequent users will **never** be manually logged out.

---

## 7. Frontend Boot Synchronization (V5.0 Resilience)
To resolve "Race Condition" bugs (F5 error):
- **initApp()**: The frontend execution is deferred until `checkAuthStatus()` resolves.
- **Handshake**: Confirming Identity BEFORE rendering tabs or triggering lookups.

---

## 8. Professional Navigation (UX Refinery)
- **Clean Slate Logout**: Hard redirect to `/login` without parameters to prevent URL pollution.
- **Admin-First Redirection**: Admins are directed to a clean `/` while players get personalized stats.
- **Discrete Administrative Access**: Dynamic "Admin Panel" injection in the profile dropdown for admins.

---
*Elevating system resilience through architectural excellence. | V6.0 Oli API Edition*
