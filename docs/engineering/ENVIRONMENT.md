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
