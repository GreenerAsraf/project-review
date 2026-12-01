# Authentication Security Architecture & Migration Plan

**Status:** Architecture Plan (Migration staged to avoid breaking cross-origin production auth without coordinated DB migration & proxy setup)  
**Date:** 2026-12-01

---

## 1. Existing Architecture

- **Token Format & Signing:** Single stateless HS256 JWT (`jsonwebtoken`) signed in `server/src/controllers/auth.controller.ts` (`register`, `login`) with `config.jwtSecret` and `expiresIn: config.jwtExpiresIn` (`1d`). Claims: `{ userId, email, role }`.
- **Token Verification:** `authenticateJWT` and `optionalAuthenticateJWT` in `server/src/middlewares/auth.ts` extract `Authorization: Bearer <token>` and call `jwt.verify()`.
- **Client Storage & Transport:**
  - `client/context/AuthContext.tsx` persists the JWT in `window.localStorage` (`localStorage.getItem("token")` / `setItem("token")` / `removeItem("token")`).
  - `client/lib/api.ts` reads `localStorage.getItem("token")` on every request and attaches `Authorization: Bearer <token>`.
  - `AuthContext` validates persisted tokens on mount via `GET /api/auth/me`.
- **Password Security:** `bcryptjs` (cost 10 on `register`/`seed`, cost 12 on `user.controller.ts:updateProfile`).
- **CORS:** `cors({ origin: config.clientUrl, credentials: true })` in `server/src/app.ts`.

---

## 2. Security Weaknesses

1. **XSS Token Exfiltration Risk (`localStorage`):** Any successful XSS attack (or compromised third-party script) can read `localStorage.getItem("token")` directly and impersonate the user for up to 24 hours.
2. **No Server-Side Token Revocation / Immediate Logout:** `logout()` only deletes the token from `localStorage`. Previously issued JWTs remain valid until `exp`, even after logout, password change (`PATCH /api/users/me`), or account compromise.
3. **Long-Lived Access Token (`1d`):** Without refresh tokens, reducing access token TTL to 15 minutes forces users to re-login repeatedly.
4. **No Cross-Tab Session Synchronization:** Signing out in one browser tab leaves other open tabs holding stale `React` user state until a reload or failed request.
5. **Cross-Origin Deployment Constraint (Vercel + Render):** Frontend (`vercel.app`) and API (`onrender.com`) are distinct top-level domains on the Public Suffix List. Naive `SameSite=None; Secure` third-party cookies are increasingly blocked by modern browsers (Safari ITP, Chrome/Firefox privacy settings).

---

## 3. Recommended Target Architecture

Adopt **Short-Lived `HttpOnly` Access Cookie + Rotating `HttpOnly` Refresh Cookie** backed by a **Same-Origin Next.js API Proxy** (or shared custom root domain, e.g., `app.example.com` + `api.example.com`):

- **Access Token (JWT):**
  - Stored in `HttpOnly; Secure; SameSite=Lax; Path=/` cookie (`pp_access`).
  - Short TTL: `15m`.
  - Carries `{ userId, role, tokenVersion }` (verified against `tokenVersion` on sensitive routes if needed).
- **Refresh Token (Opaque CSPRNG):**
  - 48-byte cryptographically random token (`pp_refresh`), stored in `HttpOnly; Secure; SameSite=Lax; Path=/api/auth`.
  - Stored **hashed (SHA-256)** in PostgreSQL (`RefreshToken` table) with `familyId`, `expiresAt` (`7d` or `30d`), `revokedAt`, `replacedById`.
  - **Rotation & Reuse Detection:** Every `POST /api/auth/refresh` issues a new refresh token + access token and marks the old refresh token `revokedAt = now()`, linked via `replacedById`. If an already-revoked refresh token is replayed, **revoke the entire `familyId`** immediately to contain theft.
- **CSRF Defense:**
  - Same-site `SameSite=Lax` cookies + strict `Origin`/`Referer` check against `config.clientUrl` + **Double-Submit CSRF Token** (`X-CSRF-Token` header matching non-HttpOnly `pp_csrf` cookie or custom header requirement on all mutating routes `POST/PATCH/PUT/DELETE`).
- **Password Change Revocation:** Increment `User.tokenVersion` and revoke all active `RefreshToken` rows for that user on password change/reset.

---

## 4. API Changes

| Endpoint | Method | Purpose | Cookie / Header Behavior |
|---|---|---|---|
| `/api/auth/register` | `POST` | Register student | Sets `pp_access`, `pp_refresh`, `pp_csrf` cookies (and optionally omits raw token once Stage 3 completes) |
| `/api/auth/login` | `POST` | Authenticate | Same cookie set; includes `createdAt` on `user` object |
| `/api/auth/refresh` | `POST` | Rotate tokens | Validates `pp_refresh` + CSRF; rotates refresh row; sets fresh `pp_access` + `pp_refresh` |
| `/api/auth/logout` | `POST` | Revoke session | Marks current refresh family revoked; clears `pp_access`, `pp_refresh` |
| `/api/auth/logout-all` | `POST` | Revoke all devices | Revokes all user `RefreshToken` rows & increments `tokenVersion` |

---

## 5. Frontend Changes

1. **Same-Origin Proxy (`client/next.config.ts`):** Add `rewrites()` mapping `/api/:path*` -> `${BACKEND_INTERNAL_URL}/api/:path*` (or deploy under shared parent domain) so cookies are first-party `SameSite=Lax`.
2. **`client/lib/api.ts`:**
   - Remove `localStorage.getItem("token")`.
   - Set `credentials: "include"` on all `fetch()` calls.
   - Attach `X-CSRF-Token` header on mutating methods.
   - Add single-flight `401` interceptor: if access token expires, coalesce concurrent calls into one `POST /api/auth/refresh`, then retry; if refresh fails, clear auth state and redirect to `/login`.
3. **`client/context/AuthContext.tsx`:**
   - Remove `token` state and `localStorage` persistence; bootstrap session exclusively from `GET /api/auth/me`.
   - Add `BroadcastChannel("projectpilot_auth")` (with `storage` event fallback) to synchronize `LOGIN`, `LOGOUT`, and `PROFILE_UPDATED` across browser tabs.

---

## 6. Database Changes

Add `tokenVersion` on `User` and a `RefreshToken` model (requires tracked Prisma migration):

```prisma
// Additions to User:
tokenVersion  Int            @default(0)
refreshTokens RefreshToken[]

model RefreshToken {
  id           String    @id @default(uuid())
  userId       String
  user         User      @relation(fields: [userId], references: [id], onDelete: Cascade)
  tokenHash    String    @unique
  familyId     String
  expiresAt    DateTime
  revokedAt    DateTime?
  replacedById String?
  userAgent    String?
  createdAt    DateTime  @default(now())

  @@index([userId])
  @@index([familyId])
}
```

---

## 7. Backward Compatibility

During migration, support **dual-token extraction** in `authenticateJWT`:
1. Check `req.cookies?.pp_access` first.
2. Fall back to `Authorization: Bearer <token>` if no cookie is present (skipping CSRF cookie check only when authenticating purely via non-cookie `Bearer` header).
3. Enforce CSRF validation whenever a cookie-backed session authenticates a state-changing request.

---

## 8. Staged Migration Plan

- **Stage 1 (Prep & Schema):** Install `cookie-parser`, add `RefreshToken` + `User.tokenVersion` via additive Prisma migration (safe on live DB, zero breaking change), configure Next.js same-origin API proxy on staging.
- **Stage 2 (Dual-Mode Server):** Issue `HttpOnly` cookies alongside JSON response on `/login` and `/register`; implement `/refresh` and `/logout`; accept cookies OR `Bearer` headers in `authenticateJWT`.
- **Stage 3 (Client Cutover):** Update `client/lib/api.ts` (`credentials: "include"` + CSRF + auto-refresh) and `AuthContext.tsx` (`BroadcastChannel` + no `localStorage`). Keep `Bearer` fallback on server for 1 release window so cached tabs degrade gracefully.
- **Stage 4 (Hardening Cutoff):** Stop returning raw JWTs in `/login` and `/register` JSON bodies, remove `Bearer` fallback from web endpoints, reduce access token TTL to `15m`.

---

## 9. Testing Strategy

- **Unit & Security Tests (Jest + Supertest):**
  - Cookie flags verified (`HttpOnly`, `SameSite=Lax`, `Secure` in prod).
  - Refresh rotation invalidates previous refresh token.
  - Replay of an old/revoked refresh token invalidates the entire `familyId` (returns `401`).
  - Mutating cookie-authenticated endpoints reject requests missing valid `X-CSRF-Token` / allowed `Origin` (`403`).
  - Password update increments `tokenVersion` and revokes existing refresh tokens.
- **E2E Browser Tests:** Multi-tab logout propagation, access token expiry silent refresh, concurrent parallel requests triggering only one `/refresh` call.

---

## 10. Rollback Strategy

Because Stage 2 keeps dual-mode (`Cookie` + `Bearer`) and additive DB columns (`tokenVersion` default `0`, new `RefreshToken` table):
1. Set feature flag `AUTH_COOKIE_MODE=false` (or revert Stage 3 client commit) to immediately restore `Bearer` header flow without dropping tables or invalidating active users.
2. Existing users seamlessly re-authenticate if cookies are cleared; zero destructive DB rollback required.

---

## Decision Record: Execution Timing

Implementing Stage 1–3 modifies the database schema (`RefreshToken`, `User.tokenVersion`), requires `cookie-parser`, and depends on a same-origin proxy (`vercel.app` <-> `onrender.com`) in production. Per Engineering Principle Rule 6 and Task 5 guidance (*"If safe implementation requires a separate migration stage, document it rather than introducing a partially working authentication system"*), the migration plan is fully specified here rather than shipping an un-migrated partial cookie auth implementation.
