# Identity & Access Architecture (Senior Framework V4.6)

This document outlines the architectural implementation of the Nikov Tracker authentication system, detailing the multi-layered security model and the professional "Always-Logged-In" UX.

## 1. Overview
The system provides a symbiotic authorization ecosystem designed for high security and streamer reliability:
1.  **Modern Auth**: JWT-based session management with **Rolling Sessions**.
2.  **Modular CORS**: Specialized policy for external platform compatibility (OBS/TikTok/Streamlabs).
3.  **God Mode (Admin Bypass)**: High-privilege role bypass for observability and management.
4.  **Legacy Killswitch**: Modern environmental control over outdated signature methods.

---

## 2. Authentication X-Ray (Technical Deep-Dive)

### A. Generation (The "Stamp")
Tokens are generated in `AuthController.login` upon successful credential verification.
-   **Structure**: JSON Web Tokens (JWT) signed with a server-side `JWT_SECRET`.
-   **Payload**: Contains non-sensitive identity metadata:
    ```json
    { "username": "...", "role": "admin|player", "playerName": "..." }
    ```
-   **Hardened Expiry**: 
    - Internal token expiry is set to **1 year** (`365d`) to ensure that static links (like OBS Browser Sources) do not disconnect mid-stream.

### B. Storage (The "Vault")
-   **Client-Side**: The token is stored in a cookie named `token`.
-   **Security Flags**: 
    - `httpOnly: true`: Prevents access via JavaScript (XSS Protection).
    - `secure: true`: Ensures data is only transmitted over HTTPS (Vercel Production).
    - `sameSite: strict`: Mitigates CSRF attacks.
-   **Server-Side**: Stateless. The server does not store active tokens; it only trusts those with a valid cryptographic signature.

### C. Verification (The "Customs")
Implemented in `middlewares/auth.js`, the verification follows a strict hierarchy for every request:
1.  **Admin Bypass**: Checks for `INTERNAL_KEY` or `ADMIN_SECRET` in headers/query.
2.  **JWT Extraction**: Attempts to retrieve the token from Cookies, then Authorization Headers, then Query Parameters.
3.  **Signature Audit**: Uses `jwt.verify()` to ensure the token has not been tampered with.
4.  **Context Injection**: Decoded data is attached to `req.user` for downstream controller logic.

### D. Overlay Killswitch (Legacy Retire)
Controls the `ALLOW_LEGACY_SIGNATURES` flag in `config/config.js`.
-   **Default**: `false` (Killswitch Active).
-   **Override**: Controlled via environment variables to allow a smooth transition if necessary.
-   **Impact**: When active, all non-JWT HMAC signatures are rejected with `401 Unauthorized`.

---

## 3. Modular CORS Policy
Implemented in `config/cors.js`, the policy is tailored for the high-performance streamer ecosystem.
-   **Whitelisted Domains**: Explicitly allows Vercel production and preview domains.
-   **Origin: null**: Specifically enabled to support Browser Sources in **OBS, TikTok Studio, and Streamlabs**, which often omit origin headers or send "null".
-   **Resilience**: Separated from the server core to allow for dynamic whitelist updates without service interruption.

---

## 4. God Mode (Admin Bypass)
Admins (`role === 'admin'`) possess specialized authorization bypasses in the `PlayerController`:
-   **Observability**: Admins can track any player's overlay without being on the static whitelist.
-   **UI Sync**: The frontend `isOverlayAuthorized` state is automatically synchronized on login for Admin roles.

---

## 5. Rolling Sessions (Infinite UX)
To balance security with high-fidelity UX, the system implements **Rolling Sessions**:
-   **Mechanism**: Every time a user visits the site or performs an API action via a valid Cookie-based session, the `auth.js` middleware re-signs the token.
-   **Renewal**: A fresh cookie is issued with a new **30-day** `maxAge`.
-   **Benefit**: Frequent users will **never** be manually logged out, providing an "Always-On" experience.

---

## 6. Security Guardrails

### A. Overlay Security (URL Hopping)
Overlays are gated by the `PlayerController`. Standard players are strictly limited to their own registered `playerName`.

### B. Uniqueness Guard (Fortnite Identity)
Account-to-Nick mapping is 1:1. Once a nick is claimed by an account, it cannot be claimed by another, preventing identity hijacking.

---
## 7. Professional Navigation (UX Refinery)

### A. Clean Slate Logout
Implemented in `public/index.html`, logout now performs a hard redirect to `/login` without parameters. This ensures a neutral state for the next session, preventing URL pollution.

### B. Admin-First Redirection
- **Login**: Admins are directed to the root `/` (Home) with a clean URL. Normal players are directed to `/?name=...`.
- **View Router**: The server-side router (`viewRoutes.js`) allows Admins to stay on the root `/` page, whereas it auto-redirects standard players to their personalized stats.

### C. Discrete Administrative Access
- **Injection**: A dedicated "Admin Dashboard" link is dynamically injected into the profile dropdown for authenticated admins.
- **Optical Alignment**: The dropdown uses responsive alignment (`left: 0` on Desktop) to ensure the administrative menu does not obscure the user's display name.

---
*Elevating system resilience through architectural excellence. | Resilience Patch V4.6*
