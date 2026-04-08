# Identity & Access Architecture (Senior Framework V3.0)

This document outlines the architectural implementation of the Nikov Tracker authentication system, which replaces legacy IP-blocking with a professional, dual-layer access model.

## 1. Overview
The system provides two symbiotic access methods:
1.  **Modern Auth**: JWT-based session management for team members and colleagues.
2.  **God Mode (Master Bypass)**: A persistent, emergency access route for the owner.

## 2. Authentication Layers

### A. Modern JWT Layer
- **Standard**: JSON Web Tokens (JWT) signed with `JWT_SECRET`.
- **Session Duration**: 30 days (`SESSION_DURATION` in `AuthController`).
- **Security**: 
    - Cookies are flagged as `httpOnly` (prevents XSS theft).
    - `secure: true` in production (requires HTTPS).
    - `sameSite: strict` (mitigates CSRF).
- **Hashing**: Passwords are secure via `bcryptjs` using **12 rounds** of salting (Hardened).

### B. God Mode (Master Key)
- **Mechanism**: The `ADMIN_SECRET` environment variable acts as a "Golden Key".
- **Bypass**: Any administrative route can be accessed by appending `?key=YOUR_SECRET` to the URL.
- **Identity**: Users authenticated via this method are identified as `root_admin` with the player name `Nikov (GodMode)`.
- **Purpose**: Ensures the owner never loses access if Redis is unavailable or if a password is forgotten.

## 3. Persistence Model
User data is stored in **Vercel KV (Redis)** under the `auth:users` hash.
- **Format**: JSON-serialized objects containing hashed passwords, roles, and linked player names.
- **Efficiency**: Lookups are O(1), ensuring zero performance impact (Redis Tax reduction).

## 4. User-Player Linking
Each access account (`username`) is linked to a `playerName` (Fortnite nickname).
- **Mapping**: Allows for personalized administrative views and future "Profile" features.
- **Editability**: Admins can update the linked player name via the Dashboard without deleting and recreating accounts.

## 5. Security Protocols
- **IP Protection**: The legacy IP-blocking is preserved in the codebase but deactivated in favor of identity-based security.
- **Environment**: Sensitive secrets (`JWT_SECRET`, `ADMIN_SECRET`) must be managed via Vercel Environment Variables.

---
*Elevating system resilience through architectural excellence.*
