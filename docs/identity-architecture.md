# Identity & Access Architecture (Senior Framework V4.2)

This document outlines the architectural implementation of the Nikov Tracker authentication system, detailing the multi-layered security model and the professional "Always-Logged-In" UX.

## 1. Overview
The system provides a symbiotic authorization ecosystem designed for high security and streamer reliability:
1.  **Modern Auth**: JWT-based session management with **Rolling Sessions**.
2.  **God Mode (Master Bypass)**: Persistent, emergency access route via `ADMIN_SECRET`.
3.  **Legacy HMAC Layer**: Specialized signature-based access for OBS overlays.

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
1.  **Legacy Bypass**: Checks `?key=` or `?token=` headers against `ADMIN_SECRET` (God Mode).
2.  **JWT Extraction**: Attempts to retrieve the token from Cookies, then Authorization Headers, then Query Parameters.
3.  **Signature Audit**: Uses `jwt.verify()` to ensure the token has not been tampered with.
4.  **Context Injection**: Decoded data is attached to `req.user` for downstream controller logic.

---

## 3. Rolling Sessions (Infinite UX)
To balance security with high-fidelity UX, the system implements **Rolling Sessions**:
-   **Mechanism**: Every time a user visits the site or performs an API action via a valid Cookie-based session, the `auth.js` middleware re-signs the token.
-   **Renewal**: A fresh cookie is issued with a new **30-day** `maxAge`.
-   **Benefit**: Frequent users (who visit at least once every 30 days) will **never** be manually logged out, providing an "Always-On" experience similar to Gmail or Vercel.

---

## 4. Redirect & Logout Hygiene

### A. Manual Logout (Clean Slate)
When a user clicks "Sair" (`handleLogout` in `ui.js`), the system performs a **Clean Redirect**:
-   Clears the server-side cookie.
-   Redirects to `/login` **without parameters**.
-   This avoids "session pollution" where a user logging out finds themselves redirected to a previous path unexpectedly.

### B. Unauthorized Redirect (Continuity)
If a user attempts to access a protected route (e.g., `/admin`) while unauthorized, the system redirects them with a `?redirect=/admin` parameter.
-   After login, the system honors this parameter to return the user exactly to where they were interrupted.

---

## 5. Security Guardrails

### A. Overlay Security (URL Hopping)
Overlays are gated by the `PlayerController`. Even with a valid token, a `player` (standard user) is blocked from accessing data for any nickname other than their own `playerName`.

### B. Uniqueness Guard (Fortnite Identity)
No two accounts can share the same Fortnite nickname (case-insensitive). This is enforced by `UserService` during account creation and profile updates to prevent identity fragmentation.

---
*Elevating system resilience through architectural excellence. | Resilience Patch V4.2*
