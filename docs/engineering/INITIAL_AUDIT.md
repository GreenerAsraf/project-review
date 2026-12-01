# ProjectPilot — Initial Engineering Audit Report

**Audit Date:** 2026-12-01  
**Scope:** Full-stack discovery across `client/` (Next.js 16), `server/` (Express 5 + Prisma 6 + PostgreSQL), CI/CD, tests, and dependencies.  
**Methodology:** Direct source inspection, static type checking, ESLint analysis, Jest test execution, and `npm audit --no-workspaces`.

---

## 1. Architecture Overview & Repository Structure

ProjectPilot is an npm-workspaces monorepo (`c:\ph-task\package.json`) with two main applications:

```text
c:\ph-task\
├── package.json              # Workspace root ("client", "server")
├── render.yaml               # Render deployment blueprint (server only)
├── client/                   # Next.js 16.4.2 (App Router, React 19.3, Tailwind v4, TypeScript)
│   ├── app/
│   │   ├── page.tsx          # Public landing page + public stats + navigation
│   │   ├── login/page.tsx    # Login form (client Zod + POST /api/auth/login)
│   │   ├── register/page.tsx # Student registration (POST /api/auth/register)
│   │   ├── student/page.tsx  # Student portal (submit, edit pending, delete, mentor feedback view)
│   │   ├── mentor/page.tsx   # Mentor review queue (filter, paginate, approve/reject, star rating, feedback)
│   │   ├── showcase/page.tsx # Public showcase gallery (search, filter, sort, likes, comments modal, slideshow)
│   │   └── settings/page.tsx # Profile name & password update
│   ├── components/           # NavigationBar, UserProfileMenu, UserAvatar, ShowcaseSlideshow, ShowcaseCard, ProjectDetailModal, CommentSection, CoverImage, StarRating, ui/*
│   ├── context/AuthContext.tsx # Client JWT persistence in localStorage + /auth/me hydration
│   └── lib/api.ts            # Fetch wrapper injecting Bearer token + typed endpoints
└── server/                   # Express 5.3.0 + TypeScript 6 + Prisma 6.19.3 + Neon PostgreSQL
    ├── prisma/
    │   ├── schema.prisma     # User, Submission, ProjectLike, ProjectComment
    │   └── seed.ts           # Optional initial mentor seeding via env vars
    ├── src/
    │   ├── app.ts            # Middleware stack + /health + route mounting
    │   ├── server.ts         # Express HTTP listener
    │   ├── config/index.ts   # Env loading via dotenv
    │   ├── controllers/      # auth, submission, mentor, public, user
    │   ├── middlewares/      # auth (JWT + RBAC), validate (Zod), rateLimit, securityHeaders, requestLogger, errorHandler
    │   ├── routes/           # auth, submission, comment, mentor, public, user
    │   ├── schemas/index.ts  # Zod schemas & inferred types
    │   └── services/prisma.ts# Singleton PrismaClient
    └── tests/                # Jest + Supertest (4 mocked unit suites + 1 live DB integration suite)
```

---

## 2. Baseline Verification Results (Pre-Edit)

| Check | Command | Result | Notes |
|---|---|---|---|
| Server TypeScript | `server`: `tsc --noEmit` | **PASS** (0 errors) | Strict TS enabled |
| Client TypeScript | `client`: `tsc --noEmit` | **PASS** (0 errors) | Strict TS enabled |
| Client ESLint | `client`: `eslint .` | **FAIL** (22 errors, 14 warnings) | `react-hooks/set-state-in-effect`, `react-hooks/purity` (`Date.now()` in render), `react/no-unescaped-entities`, unused vars, `<img>` warnings |
| Server Unit Tests | `server`: `jest --testPathIgnorePatterns=e2e_integration` | **FAIL** (3 suites pass, 1 suite fails; 25/26 pass) | `tests/mentor.test.ts` fails (`PATCH /api/mentor/submissions/:id/status` expects `{ status: "APPROVED" }`, controller now sets `rating: null, feedback: null, reviewedAt`) |
| Server E2E Test | `server`: `tests/e2e_integration.test.ts` | **FAIL in offline/sandbox** | Connects directly to live Neon PostgreSQL via `.env` (`ep-quiet-rain-...neon.tech:5432`) instead of isolated test DB |
| Server `npm audit` | `server`: `npm.cmd audit --no-workspaces --json` | **24 vulnerabilities** (1 critical, 5 high, 18 moderate) | `cross-spawn` (critical), `body-parser` (high DoS), `prisma` / `@prisma/config` / `deepmerge-ts` / `effect` (high), `jest` / `minimatch` / `glob` (moderate) |
| Client `npm audit` | `client`: `npm.cmd audit --no-workspaces --json` | **9 vulnerabilities** (1 critical, 8 moderate) | `cross-spawn` (critical), `next` 16.4.2 (7 advisories, fix in 16.4.6), `@typescript-eslint/*` / `minimatch` (moderate) |
| CI/CD | `.github/` | **MISSING** | No `.github/workflows` automated checks |

---

## 3. Critical User Workflow Traceability Matrix

| Workflow | Frontend Entry | API Route | Controller / Logic | Current Status & Gaps |
|---|---|---|---|---|
| 1. Registration | `client/app/register/page.tsx` | `POST /api/auth/register` | `auth.controller.ts:register` | Works; assigns `STUDENT`; uses bcrypt cost `10` (vs `12` in `user.controller.ts`); no email verification |
| 2. Login | `client/app/login/page.tsx` | `POST /api/auth/login` | `auth.controller.ts:login` | Works; returns JWT + `{ id, name, email, role }` (`createdAt` omitted) |
| 3. Auth Persistence | `client/context/AuthContext.tsx` | `GET /api/auth/me` | `auth.controller.ts:getMe` | Uses `localStorage` (`token`); no `HttpOnly` cookie / refresh token / revocation; triggers `react-hooks/set-state-in-effect` |
| 4. Profile Updates | `client/app/settings/page.tsx` | `PATCH /api/users/me` | `user.controller.ts:updateProfile` | Updates DB, **but `AuthContext` is not refreshed**, leaving `NavigationBar`/`UserProfileMenu` stale; no rate limiter on `/users/me` |
| 5. Project Submission | `client/app/student/page.tsx` | `POST /api/submissions` | `submission.controller.ts:createSubmission` | Works with rate limit (`5 / 15m`), repo URL normalization + DB unique constraint; **`screenshotUrl` lacks `http/https` protocol check** on server |
| 6. Submission Approval | `client/app/mentor/page.tsx` | `PATCH /api/mentor/submissions/:id/status` | `mentor.controller.ts:updateSubmissionStatus` | Works; overwrites single `rating`/`feedback`/`reviewedAt` directly on `Submission` |
| 7. Submission Rejection | `client/app/mentor/page.tsx` | `PATCH /api/mentor/submissions/:id/status` | `mentor.controller.ts:updateSubmissionStatus` | Works, but student cannot revise & resubmit once rejected |
| 8. Project Resubmission | — | — | `submission.controller.ts:updateSubmission` | **Missing:** `updateSubmission` rejects any status `!== "PENDING"`, blocking `REJECTED → PENDING` revision |
| 9. Likes | `ShowcaseCard.tsx`, `ProjectDetailModal.tsx` | `POST /api/submissions/:id/like` | `submission.controller.ts:toggleLikeSubmission` | **Bug:** backend selects `status` but **does not reject likes on `PENDING`/`REJECTED` projects**; no rate limiting |
| 10. Comments | `CommentSection.tsx` | `POST /api/submissions/:id/comments`, `DELETE /api/comments/:commentId` | `submission.controller.ts:addComment`, `deleteComment`, `public.controller.ts:getSubmissionComments` | **Bugs:** `addComment` and `getSubmissionComments` **do not enforce `status === "APPROVED"`**; duplicate delete route (`/api/submissions/comments/:id` & `/api/comments/:id`); no rate limiting |
| 11. Mentor Reviews | `client/app/mentor/page.tsx` | `PATCH /api/mentor/submissions/:id/status` | `mentor.controller.ts:updateSubmissionStatus` | Single review stored inline on `Submission`; no `reviewerId`, no rubric breakdown, no review history |
| 12. Notifications | — | — | — | **Missing:** no `Notification` model, endpoints, or UI |
| 13. Public Showcase | `client/app/showcase/page.tsx` | `GET /api/public/showcase`, `/featured` | `public.controller.ts` | Works with pagination/search/filter/sort; lacks `(status, createdAt)` and `(status, rating)` composite DB indexes |

---

## 4. Verified Findings Register (Ordered by Severity)

### P0 — Critical Security & Correctness

1. **P0-1: Insecure Hardcoded JWT Secret Fallback & Missing Startup Env Validation**
   - **Evidence:** `server/src/config/index.ts:8` (`jwtSecret: process.env.JWT_SECRET || "default_dev_secret_key_change_in_production"`), `server/src/server.ts`, `server/src/app.ts`.
   - **Root Cause:** Configuration reads `process.env` directly with a static fallback string and performs no startup validation.
   - **Impact:** If deployed without `JWT_SECRET`, anyone knowing the open-source fallback string can forge `MENTOR` JWTs and compromise the system.
   - **Recommended Solution:** Create `validateEnv()` executed before server startup/app initialization that enforces `JWT_SECRET` presence and cryptographic length/strength in production, validates `DATABASE_URL` and `CLIENT_URL`, and avoids insecure production fallbacks.

2. **P0-2: Non-Approved Submissions Can Receive Likes, Comments, and Public Comment Reads**
   - **Evidence:** `server/src/controllers/submission.controller.ts:315-323` (`toggleLikeSubmission`), `386-394` (`addComment`); `server/src/controllers/public.controller.ts:313-321` (`getSubmissionComments`).
   - **Root Cause:** `toggleLikeSubmission` fetches `{ id, status }` without checking `status === "APPROVED"`; `addComment` and `getSubmissionComments` only check `{ id }`.
   - **Impact:** Any authenticated user (or anonymous user reading public comments) with a submission UUID can interact with or leak comments on `PENDING` or `REJECTED` submissions.
   - **Recommended Solution:** Enforce `submission.status === "APPROVED"` (returning `403 Forbidden` for unauthorized interaction) in `toggleLikeSubmission` and `addComment`, and protect `getSubmissionComments` for non-approved submissions.

3. **P0-3: Missing Protocol Restriction on Server `screenshotUrl` Validation**
   - **Evidence:** `server/src/schemas/index.ts:64-69` (`createSubmissionSchema.screenshotUrl`) and `118-123` (`updateSubmissionSchema.screenshotUrl`).
   - **Root Cause:** Unlike `repoUrl` and `liveUrl`, `screenshotUrl` validates `.url(...)` without `.refine((url) => /^https?:\/\//i.test(url))`. Note that Zod `.url()` accepts non-HTTP protocols such as `ftp://`, `file://`, or `javascript:` depending on parser behavior.
   - **Impact:** Unsafe or unexpected URL schemes can be stored in PostgreSQL and rendered into `<img src={...}>`.
   - **Recommended Solution:** Extract a shared reusable `httpUrlSchema` helper in `server/src/schemas/index.ts` enforcing `http://` or `https://` across `repoUrl`, `liveUrl`, and `screenshotUrl`.

4. **P0-4: Known Vulnerabilities in Direct & Transitive Dependencies (`next`, `body-parser`, `cross-spawn`, `prisma`)**
   - **Evidence:** `client/package.json` (`next: 16.4.2`), `npm audit --no-workspaces --json` outputs on `client/` (9 vulns, 1 critical, 8 moderate) and `server/` (24 vulns, 1 critical, 5 high, 18 moderate).
   - **Root Cause:** Outdated patch/minor releases (`next` <=16.4.4 has 7 advisories fixed in `16.4.6`; `body-parser` <2.4.0 DoS; `cross-spawn` <7.1.0 command injection on Windows).
   - **Impact:** Exposure to known Next.js caching/header disclosure CVEs and Express `body-parser` DoS.
   - **Recommended Solution:** Upgrade `next` (`16.4.6` or latest safe `16.4.x`), update safe transitive/direct dependencies without blind `--force`, and document remaining accepted/dev-only risks in `docs/security/DEPENDENCY_AUDIT.md`.

5. **P0-5: Client JWT Stored in `localStorage` Without Refresh Tokens, Revocation, or CSRF Defense**
   - **Evidence:** `client/context/AuthContext.tsx:24,45,56`, `client/lib/api.ts:198`, `server/src/controllers/auth.controller.ts:43,80`.
   - **Root Cause:** Stateless `1d` bearer token persisted in `localStorage` and sent via `Authorization` header.
   - **Impact:** Any XSS payload can exfiltrate the user's token for the entire 24h lifetime, and tokens cannot be revoked on logout or password change.
   - **Recommended Solution:** Produce `docs/security/AUTH_MIGRATION_PLAN.md` evaluating `HttpOnly; Secure; SameSite` cookies, short-lived access tokens, refresh token rotation + reuse detection, revocation, and CSRF protection before executing a staged, backward-compatible migration.

6. **P0-6: Existing Unit Test Failure (`tests/mentor.test.ts`)**
   - **Evidence:** `server/tests/mentor.test.ts:127-132`.
   - **Root Cause:** Phase A updated `mentor.controller.ts:145-152` to write `rating`, `feedback`, and `reviewedAt`, but `mentor.test.ts` still asserts `data: { status: "APPROVED" }` strictly.
   - **Impact:** Test suite reports false failure on baseline CI.
   - **Recommended Solution:** Update `mentor.test.ts` expectations and add tests for rating/feedback evaluation.

---

### P1 — Workflow Reliability & User Experience

7. **P1-1: Stale User Profile State After Display Name Update**
   - **Evidence:** `client/app/settings/page.tsx:120-121`, `client/context/AuthContext.tsx:7-13`.
   - **Root Cause:** `AuthContext` only fetches `/auth/me` once on mount and exposes `login`/`logout`, with no `refreshUser` or `updateUser` method.
   - **Impact:** Updating display name in Settings succeeds in DB, but `NavigationBar` / `UserProfileMenu` still shows the old name until reload.

8. **P1-2: Settings Page Displays `Date.now()` Instead of Actual Registration Date**
   - **Evidence:** `client/app/settings/page.tsx:400` (`new Date(user.id.substring(0, 8) === "" ? Date.now() : Date.now())`), `server/src/controllers/auth.controller.ts:88-93` (`login` omits `createdAt`), `client/lib/api.ts:3-8` (`User` lacks `createdAt`).
   - **Root Cause:** `User` type and `login` response omit `createdAt`, and Settings used a placeholder expression triggering `react-hooks/purity` lint errors.

9. **P1-3: Rejected Projects Cannot Be Revised and Resubmitted**
   - **Evidence:** `server/src/controllers/submission.controller.ts:211-216`, `client/app/student/page.tsx`.
   - **Root Cause:** `updateSubmission` forbids editing any non-`PENDING` submission, and there is no `resubmit` endpoint or transition `REJECTED → PENDING`.
   - **Impact:** Students whose project is rejected must delete their submission (losing mentor feedback) and recreate it from scratch.

10. **P1-4: Missing Email Verification & Forgot/Reset Password Flow**
    - **Evidence:** `server/prisma/schema.prisma:23-36` (`User` has no `emailVerified` or token fields), `server/src/routes/auth.routes.ts`.
    - **Root Cause:** Only `register`, `login`, `me`, and `mentor-only` exist.
    - **Impact:** Unverified emails can register; users who forget passwords cannot self-recover accounts.

11. **P1-5: External Unverified `screenshotUrl` Input & External-Only DiceBear Avatars**
    - **Evidence:** `client/app/student/page.tsx:94,709`, `client/components/UserAvatar.tsx:47`.
    - **Root Cause:** No file upload service exists; images depend on arbitrary external URLs.
    - **Impact:** Broken external links, lack of file-type/content verification, and inability for users to upload custom screenshots or avatars.

12. **P1-6: Client ESLint Errors (22 Errors, 14 Warnings)**
    - **Evidence:** ESLint output across `AuthContext.tsx`, `CoverImage.tsx`, `CommentSection.tsx`, `mentor/page.tsx`, `student/page.tsx`, `showcase/page.tsx`, `settings/page.tsx`, `ProjectDetailModal.tsx`, `ShowcaseCard.tsx`.
    - **Root Cause:** Synchronous `setState` calls in `useEffect`, unescaped JSX quotes, unused variables, and impure `Date.now()` in render.

---

### P2 — Product Evolution

13. **P2-1: Single Inline Review Fields on `Submission` (No Multi-Reviewer / Rubric / History)**
    - **Evidence:** `server/prisma/schema.prisma:52-54` (`rating`, `feedback`, `reviewedAt` directly on `Submission`), `server/src/controllers/mentor.controller.ts:145-152`.
    - **Root Cause:** Evaluation was originally added as nullable columns on `Submission`.
    - **Impact:** Overwrites previous reviews on re-evaluation, lacks `reviewerId` attribution, and has no rubric scoring.

14. **P2-2: Missing Rate Limiting on Likes, Comments, and Profile Updates**
    - **Evidence:** `server/src/middlewares/rateLimit.ts`, `server/src/routes/submission.routes.ts:30,33`, `server/src/routes/user.routes.ts:16`.
    - **Root Cause:** Only `authLimiter` and `submissionLimiter` are implemented.
    - **Impact:** Susceptible to comment spam, like-toggle flooding, and repeated password verification attempts on `PATCH /api/users/me`.

15. **P2-3: No In-App Notification System**
    - **Evidence:** `server/prisma/schema.prisma` (no `Notification` model), `client/components/NavigationBar.tsx`.
    - **Impact:** Students miss approvals, rejections, mentor feedback, likes, and comments unless they poll dashboards manually.

16. **P2-4: No Automated GitHub Repository Metadata Enrichment**
    - **Evidence:** `server/src/controllers/submission.controller.ts`, `server/prisma/schema.prisma`.
    - **Impact:** Projects show static URLs without stars, forks, primary language, or last-updated signals.

---

### P3 — Database, Testing & DevOps Risks

17. **P3-1: Missing Prisma Migration History (`prisma/migrations/`)**
    - **Evidence:** `server/prisma/` contains only `schema.prisma` and `seed.ts`; schema was synced via `prisma db push`.
    - **Impact:** Production schema changes lack auditable, repeatable migration history and safe data-backfill scripts (high risk when adding `SubmissionReview` or modifying `User`/`Submission`).

18. **P3-2: Missing Database Composite Indexes for Showcase & Notification Queries**
    - **Evidence:** `server/prisma/schema.prisma:65-66` (`@@index([studentId])`, `@@index([status])` only).
    - **Impact:** `ORDER BY createdAt DESC` and `ORDER BY rating DESC` filtered by `status = APPROVED` degrade as table size grows.

19. **P3-3: E2E Integration Test Tied to Live `.env` Database & Zero Tests for Showcase/Social/User Endpoints**
    - **Evidence:** `server/tests/e2e_integration.test.ts`, `server/tests/` directory.
    - **Impact:** Running full `jest` connects to the remote Neon database; `public.controller.ts`, likes, comments, and `user.controller.ts` have zero automated unit/integration tests.

20. **P3-4: Missing CI/CD Pipeline & `next.config.ts` Remote Image Configuration**
    - **Evidence:** No `.github/workflows/`; `client/next.config.ts` has no `images.remotePatterns`.
    - **Impact:** Regressions (like broken `mentor.test.ts` and 22 ESLint errors) reach `main` undetected.
