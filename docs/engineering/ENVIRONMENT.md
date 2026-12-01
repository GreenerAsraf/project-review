# ProjectPilot Environment Configuration Guide

## Server (`server/.env`)

Startup validation is enforced by `validateEnv()` in `server/src/config/env.ts` before the Express HTTP server listens.

| Variable | Required in Dev | Required in Prod | Validation / Rules |
|---|---|---|---|
| `NODE_ENV` | Optional (`development`) | Yes (`production`) | Must be `development`, `test`, or `production`. |
| `PORT` | Optional (`5000`) | Optional (platform set) | Integer between `1` and `65535`. |
| `CLIENT_URL` | Optional (`http://localhost:3000`) | **Required** | Must be a valid `http://` or `https://` origin for CORS. |
| `DATABASE_URL` | Recommended | **Required** | Must start with `postgres://` or `postgresql://`. Use `?sslmode=require` on Neon. |
| `JWT_SECRET` | Optional (ephemeral per-process CSPRNG generated if omitted) | **Required** | Minimum 32 chars, >= 8 unique chars, never a placeholder/fallback value. |
| `JWT_EXPIRES_IN` | Optional (`1d`) | Optional (`1d`) | Valid `jsonwebtoken` expiry duration string. |
| `EMAIL_FROM` | Optional | Recommended | Sender email address for verification & password reset emails. |
| `RESEND_API_KEY` | Optional (uses console provider) | Recommended | Resend API key for transactional email delivery. |
| `CLOUDINARY_CLOUD_NAME` | Optional (uses local disk) | Recommended | Cloudinary cloud name for persistent image uploads. |
| `CLOUDINARY_API_KEY` | Optional | Recommended | Cloudinary API key for signed uploads. |
| `CLOUDINARY_API_SECRET` | Optional | Recommended | Cloudinary API secret for signing uploads (never expose to client). |
| `GITHUB_TOKEN` | Optional | Optional | Optional GitHub PAT to raise GitHub REST API rate limits for repo metadata enrichment. |

### Generating a Strong `JWT_SECRET`

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Never commit real secrets or reuse `JWT_SECRET` across environments.

---

## Client (`client/.env.local`)

| Variable | Description |
|---|---|
| `NEXT_PUBLIC_API_URL` | Base URL of the Express API (e.g., `http://localhost:5000/api` in local dev or `https://your-api.onrender.com/api` in production). |
