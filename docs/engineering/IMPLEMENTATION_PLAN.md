# ProjectPilot — Phased Engineering Implementation Plan

**Created:** 2026-12-01  
**Source:** Verified findings from `docs/engineering/INITIAL_AUDIT.md`  
**Constraint:** Preserve existing functionality and backward compatibility; verify every stage with TypeScript, ESLint, Jest, and Next.js build; never run destructive operations against production data.

---

## Dependency & Execution Order Overview

```text
Phase 1 (P0 — Security & Correctness)
  ├── Task 1: Centralized Env Validation & JWT Secret Hardening
  ├── Task 2: Approved Project Restrictions (Likes & Comments) + Fix mentor.test.ts
  ├── Task 3: Reusable HTTP/HTTPS Screenshot URL Validation
  ├── Task 4: Dependency Security Audit & Safe Upgrades -> docs/security/DEPENDENCY_AUDIT.md
  └── Task 5: Auth Architecture Analysis -> docs/security/AUTH_MIGRATION_PLAN.md (and safe staged implementation)
         │
         ▼
Phase 2 (P1 — Workflow Reliability & UX)
  ├── Task 6: Immediate Profile Refresh (AuthContext + Settings + Fix Date.now() bug + ESLint cleanups)
  ├── Task 7: Rejected Submission Resubmission Workflow (REJECTED -> PENDING + history preservation)
  ├── Task 8: Email Verification & Forgot/Reset Password (with EmailProvider abstraction & mocks)
  └── Task 9: Secure Image Upload System (ADR + backend magic-byte/size validation + storage + UI)
         │
         ▼
Phase 3 (P2 — Product Evolution)
  ├── Task 10: Multi-Reviewer & Rubric Architecture (SubmissionReview + safe migration/backfill)
  ├── Task 11: Additional Rate Limiting (/like, /comments, /users/me, /auth verify/reset)
  ├── Task 12: In-App Notification System (Model + Transactions + Polling UI)
  └── Task 13: GitHub Metadata Enrichment (Cached, non-blocking, rate-limit safe)
```

---

## Detailed Task Breakdown & Dependencies

### Phase 1 — P0: Critical Security & Correctness

| Task | Scope & Key Changes | Dependencies | Verification Gate |
|---|---|---|---|
| **Task 1: JWT Secret Hardening** | Create `server/src/config/env.ts` (`validateEnv()`), replace fallback in `server/src/config/index.ts`, run at startup in `server/src/server.ts` (and validate safely for tests), update `server/.env.example`, add unit tests. | None | Jest env validation tests pass; `tsc --noEmit` passes. |
| **Task 2: Approved Project Interaction Restrictions** | Enforce `submission.status === "APPROVED"` (403 Forbidden) in `toggleLikeSubmission`, `addComment`, and public `getSubmissionComments`. Prevent duplicate likes & fix `tests/mentor.test.ts` regression + add full social authorization tests. | Task 1 | All Jest unit tests pass (100% pass rate). |
| **Task 3: Screenshot URL Validation** | Create reusable `httpUrlSchema` in `server/src/schemas/index.ts` rejecting non-`http:`/`https:` schemes across `repoUrl`, `liveUrl`, and `screenshotUrl` (create & update). Add unit tests covering valid, empty, malformed, and forbidden protocols (`javascript:`, `data:`, `ftp:`, `file:`, `blob:`). | None | Schema & API validation Jest tests pass. |
| **Task 4: Dependency Security Audit** | Inspect `npm audit --no-workspaces` on `client` and `server`. Safely upgrade `next` (`16.4.6`) and non-breaking vulnerable packages without `--force`; verify React 19/Turbopack compatibility. Produce `docs/security/DEPENDENCY_AUDIT.md`. | Tasks 1–3 | `tsc`, `eslint`, `jest`, `next build` pass cleanly; audit report written. |
| **Task 5: Auth Security Architecture** | Produce comprehensive `docs/security/AUTH_MIGRATION_PLAN.md`. Evaluate whether `HttpOnly` cookie + refresh token rotation + CSRF defense can be safely implemented with backward compatibility (dual-mode or full migration) without breaking existing client/Vercel/Render cross-origin flows. | Task 1, Task 4 | Architecture plan documented; if implemented, full auth + CSRF + refresh + multi-tab tests pass. |

---

### Phase 2 — P1: Workflow Reliability & User Experience

| Task | Scope & Key Changes | Dependencies | Verification Gate |
|---|---|---|---|
| **Task 6: Immediate Profile Refresh + Client Lint Fixes** | Add `refreshUser` / `updateUser` in `AuthContext.tsx`; return `createdAt` in `login`; update `settings/page.tsx` to sync `AuthContext` immediately on save and fix `Date.now()` render impurity; fix ESLint errors in touched components. | Task 5 | `eslint .` passes with 0 errors on updated files; `tsc` passes; profile menu updates immediately. |
| **Task 7: Rejected Submission Resubmission Workflow** | Add Prisma schema support for submission history/resubmission tracking (preserving previous `rating`, `feedback`, `reviewedAt` in historical records or review log); allow editing `REJECTED` submissions; add `POST /api/submissions/:id/resubmit` (`REJECTED → PENDING`); update `student/page.tsx` UI. | Task 3, Task 6 | Jest integration tests for `REJECTED → PENDING` transitions and invalid state guards pass; `next build` passes. |
| **Task 8: Email Verification & Password Reset** | Add `emailVerified`, verification/reset token models (hashed tokens with expiry & single-use) in Prisma; create `EmailService` abstraction (console/mock in dev/test, SMTP/Resend ready via env); add `/verify-email`, `/resend-verification`, `/forgot-password`, `/reset-password` endpoints (rate-limited, non-enumerating) + Next.js pages. | Task 1, Task 6 | Jest security tests (hashed token, expiry, reuse prevention, anti-enumeration, mock email) pass. |
| **Task 9: Secure Image Upload System** | Document storage provider ADR (`Cloudinary` vs `UploadThing` vs `AWS S3`); implement signed/proxied upload service with magic-byte verification, MIME/size/dimension validation, rate limiting, and `avatarUrl`/`screenshotUrl` integration in Settings & Student Submission modal. | Task 3, Task 6 | Backend file-signature validation tests & client build pass; env docs updated. |

---

### Phase 3 — P2: Product Evolution

| Task | Scope & Key Changes | Dependencies | Verification Gate |
|---|---|---|---|
| **Task 10: Multi-Reviewer & Rubric Architecture** | Add `SubmissionReview` model (`submissionId`, `reviewerId`, `rating`, `feedback`, `rubricScores`, timestamps) + idempotent backfill script preserving existing `Submission.rating/feedback/reviewedAt`; enforce reviewer ownership; build multi-review & rubric UI in Mentor & Showcase/Student views. | Task 7 | Migration strategy verified; backfill idempotency & review ownership tests pass. |
| **Task 11: Additional Rate Limiting** | Extend `server/src/middlewares/rateLimit.ts` using user-key + IP fallback with safe `trust proxy` handling for `/like`, `/comments`, `PATCH /users/me`, `/resubmit`, verification/reset endpoints. Include `429` + `Retry-After` tests. | Task 2, Task 8 | Rate-limit Jest tests pass. |
| **Task 12: Notification System** | Add indexed `Notification` model; create notifications inside Prisma transactions on approval, rejection, feedback, likes, and comments (excluding self-actions); add paginated `/api/notifications`, unread count, mark-read endpoints; build Navbar notification bell + dropdown UI. | Task 2, Task 7, Task 10 | Transaction & ownership isolation tests pass; UI verified. |
| **Task 13: GitHub Metadata Enrichment** | Create GitHub API metadata service (stars, forks, language, repo description, updatedAt) with in-memory/DB TTL caching, strict GitHub URL validation, graceful handling of 404/private/rate-limited repos, non-blocking async enrichment on submission creation, and UI badges. | Task 3, Task 7 | Unit tests with mocked `fetch` covering 200, 404, 403/rate-limit, and timeout fallbacks pass. |

---

## Database Safety Protocol (Applies to Phases 1–3)

- Live `.env` points to a Neon PostgreSQL instance. No destructive commands (`prisma migrate reset`, `DROP`, `TRUNCATE`, or unreviewed `prisma db push`) will be executed against production.
- All automated Jest tests must remain isolated via mocks (`jest.mock`) or an explicit separate `TEST_DATABASE_URL`, never mutating production data.
- Schema changes will be reflected cleanly in `server/prisma/schema.prisma` with documented SQL migration / backfill steps for the operator to review and apply safely in staging/production.
