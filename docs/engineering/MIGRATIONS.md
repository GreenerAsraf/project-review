# Database Migration & Schema Evolution Log

Per ProjectPilot database safety rules, schema changes are additive and never executed destructively against production databases. Apply the SQL / Prisma migration below in staging first, then production.

---

## Migration 001 — Task 7: Submission Resubmission & History

Adds resubmission tracking to `Submission` and introduces `SubmissionHistory` to preserve previous mentor evaluations/feedback on `REJECTED -> PENDING` transitions.

### SQL Preview (PostgreSQL)

```sql
ALTER TABLE "Submission"
  ADD COLUMN IF NOT EXISTS "resubmittedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "resubmissionCount" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS "SubmissionHistory" (
  "id" TEXT NOT NULL,
  "submissionId" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "previousStatus" "SubmissionStatus" NOT NULL,
  "newStatus" "SubmissionStatus" NOT NULL,
  "rating" INTEGER,
  "feedback" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "note" TEXT,
  "actorId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SubmissionHistory_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SubmissionHistory_submissionId_fkey"
    FOREIGN KEY ("submissionId") REFERENCES "Submission"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "SubmissionHistory_submissionId_idx"
  ON "SubmissionHistory"("submissionId");
```

---

## Migration 002 — Task 8: Email Verification & Password Reset Tokens

Adds `emailVerified` and `emailVerifiedAt` to `User`, plus `AuthToken` for SHA-256 hashed single-use verification and password reset tokens.

### SQL Preview (PostgreSQL)

```sql
DO $$ BEGIN
  CREATE TYPE "AuthTokenType" AS ENUM ('EMAIL_VERIFICATION', 'PASSWORD_RESET');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "emailVerified" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "emailVerifiedAt" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "AuthToken" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "type" "AuthTokenType" NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AuthToken_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AuthToken_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "AuthToken_tokenHash_key" ON "AuthToken"("tokenHash");
CREATE INDEX IF NOT EXISTS "AuthToken_userId_type_idx" ON "AuthToken"("userId", "type");
```

---

## Migration 003 — Task 9: User Avatar URL

Adds nullable `avatarUrl` on `User` for uploaded profile avatars.

### SQL Preview (PostgreSQL)

```sql
ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "avatarUrl" TEXT;
```

---

## Migration 004 — Task 10: Multi-Reviewer & Rubric Architecture

Adds `SubmissionReview` table for multi-mentor evaluations and rubric breakdowns, plus an idempotent backfill preserving existing inline `Submission.rating` / `Submission.feedback` / `Submission.reviewedAt` records.

### SQL Preview (PostgreSQL)

```sql
CREATE TABLE IF NOT EXISTS "SubmissionReview" (
  "id" TEXT NOT NULL,
  "submissionId" TEXT NOT NULL,
  "reviewerId" TEXT NOT NULL,
  "decision" "SubmissionStatus" NOT NULL,
  "rating" INTEGER NOT NULL,
  "feedback" TEXT,
  "rubricScores" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SubmissionReview_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SubmissionReview_submissionId_fkey"
    FOREIGN KEY ("submissionId") REFERENCES "Submission"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SubmissionReview_reviewerId_fkey"
    FOREIGN KEY ("reviewerId") REFERENCES "User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "SubmissionReview_submissionId_reviewerId_key"
  ON "SubmissionReview"("submissionId", "reviewerId");
CREATE INDEX IF NOT EXISTS "SubmissionReview_submissionId_idx"
  ON "SubmissionReview"("submissionId");
CREATE INDEX IF NOT EXISTS "SubmissionReview_reviewerId_idx"
  ON "SubmissionReview"("reviewerId");

-- Safe idempotent backfill of legacy single-review fields (assigns to earliest MENTOR user)
INSERT INTO "SubmissionReview" ("id", "submissionId", "reviewerId", "decision", "rating", "feedback", "createdAt", "updatedAt")
SELECT
  gen_random_uuid()::text,
  s."id",
  (SELECT u."id" FROM "User" u WHERE u."role" = 'MENTOR' ORDER BY u."createdAt" ASC LIMIT 1),
  s."status",
  COALESCE(s."rating", 3),
  s."feedback",
  COALESCE(s."reviewedAt", s."updatedAt"),
  COALESCE(s."reviewedAt", s."updatedAt")
FROM "Submission" s
WHERE s."status" IN ('APPROVED', 'REJECTED')
  AND (s."rating" IS NOT NULL OR s."feedback" IS NOT NULL)
  AND EXISTS (SELECT 1 FROM "User" u WHERE u."role" = 'MENTOR')
ON CONFLICT ("submissionId", "reviewerId") DO NOTHING;
```

---

## Migration 005 — Task 12: In-App Notification System

Adds `NotificationType` enum and indexed `Notification` table for transactional in-app alerts on approvals, rejections, feedback updates, likes, and comments.

### SQL Preview (PostgreSQL)

```sql
DO $$ BEGIN
  CREATE TYPE "NotificationType" AS ENUM (
    'SUBMISSION_APPROVED',
    'SUBMISSION_REJECTED',
    'SUBMISSION_FEEDBACK',
    'PROJECT_LIKED',
    'PROJECT_COMMENTED'
  );
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS "Notification" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "actorId" TEXT,
  "submissionId" TEXT,
  "type" "NotificationType" NOT NULL,
  "title" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "link" TEXT,
  "readAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Notification_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Notification_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "Notification_actorId_fkey"
    FOREIGN KEY ("actorId") REFERENCES "User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "Notification_submissionId_fkey"
    FOREIGN KEY ("submissionId") REFERENCES "Submission"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "Notification_userId_readAt_createdAt_idx"
  ON "Notification"("userId", "readAt", "createdAt");
CREATE INDEX IF NOT EXISTS "Notification_userId_createdAt_idx"
  ON "Notification"("userId", "createdAt");
```

---

## Migration 006 — Task 13: Cached GitHub Metadata Enrichment

Adds nullable cached repository metadata columns to `Submission` for non-blocking GitHub stats enrichment and TTL caching.

### SQL Preview (PostgreSQL)

```sql
ALTER TABLE "Submission"
  ADD COLUMN IF NOT EXISTS "githubStars" INTEGER,
  ADD COLUMN IF NOT EXISTS "githubForks" INTEGER,
  ADD COLUMN IF NOT EXISTS "githubLanguage" TEXT,
  ADD COLUMN IF NOT EXISTS "githubDescription" TEXT,
  ADD COLUMN IF NOT EXISTS "githubUpdatedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "githubFetchedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "githubStatus" TEXT;
```
