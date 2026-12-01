# API Rate Limiting Policy

All sensitive and mutating endpoints are protected by `express-rate-limit` in `server/src/middlewares/rateLimit.ts`, with `app.set("trust proxy", 1)` enabled for Render/Vercel reverse proxies.

| Limiter | Endpoints | Window | Max | Keying Strategy |
|---|---|---|---|---|
| `authLimiter` | `POST /api/auth/login`, `/register` | 15 min | 20 | Client IP |
| `createAuthRecoveryLimiter(5)` | `POST /api/auth/forgot-password`, `/resend-verification` | 15 min | 5 | Client IP |
| `createAuthRecoveryLimiter(10)` | `POST /api/auth/verify-email`, `/reset-password` | 15 min | 10 | Client IP |
| `submissionLimiter` | `POST /api/submissions` | 15 min | 5 | User ID (IP fallback) |
| `resubmitLimiter` | `POST /api/submissions/:id/resubmit` | 15 min | 10 | User ID (IP fallback) |
| `likeLimiter` | `POST /api/submissions/:id/like` | 1 min | 30 | User ID (IP fallback) |
| `commentLimiter` | `POST /api/submissions/:id/comments` | 15 min | 20 | User ID (IP fallback) |
| `profileUpdateLimiter` | `PATCH /api/users/me` | 15 min | 15 | User ID (IP fallback) |
| `githubRefreshLimiter` | `POST /api/submissions/:id/github-refresh` | 15 min | 15 | User ID (IP fallback) |
| `uploadLimiter` | `POST /api/uploads/image` | 15 min | 20 | Client IP |

Exceeding a limit returns HTTP `429 Too Many Requests` with `Retry-After` and `RateLimit-*` headers.
