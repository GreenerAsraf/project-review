# ADR-001: Image Upload Storage Provider Selection

**Status:** Accepted  
**Date:** 2026-12-01  
**Context:** ProjectPilot requires secure image uploads for **user avatars** and **project screenshots**, replacing unverified external URL pasting with server-validated uploads.

---

## 1. Options Evaluated

| Criterion | Cloudinary | UploadThing | AWS S3 (+ CloudFront) |
|---|---|---|---|
| **Cost** | Generous free tier (25 GB storage/bandwidth) | Free tier (2 GB storage) | Pay-per-GB + request + egress fees |
| **Integration Complexity** | Low (REST signed upload / Node SDK) | Low (Next.js-centric, less idiomatic for separate Express API) | Medium-High (IAM, bucket policies, CORS, CloudFront CDN) |
| **Security Controls** | Signed uploads, strict format allowlist, automatic re-encoding strips embedded payloads | Built-in auth callbacks, limited image inspection | Private buckets + presigned URLs; requires separate Lambda/worker for image sanitization |
| **Image Transformations** | Built-in WebP/AVIF auto-format, resize, crop, quality optimization | Basic CDN delivery only | Requires CloudFront + Lambda@Edge / external service |
| **Next.js Compatibility** | First-class (`res.cloudinary.com` remotePattern) | First-class (`utfs.io`) | Works with CloudFront domain |
| **Scalability** | High (global CDN included) | Good for small/medium apps | Unlimited |

---

## 2. Decision

Adopt **Cloudinary** as the primary production object storage provider, fronted by a **pluggable `ImageStorageProvider` abstraction** in `server/src/services/upload.service.ts`:

1. **Server-Validated Binary Upload (`POST /api/uploads/image`):**
   - Authenticated users upload raw image bytes (`<= 5 MB`) to Express.
   - Express inspects **actual magic bytes** (PNG, JPEG, WebP) and **parses image dimensions** (`32x32` up to `4096x4096`) before touching storage—never trusting client-supplied `Content-Type` or filenames.
   - SVG files are explicitly rejected to prevent stored XSS.
2. **Provider Strategy:**
   - **Production (`CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` set):** Signed SHA-1 upload to Cloudinary REST API with `folder=projectpilot/{purpose}` and UUID `public_id`.
   - **Local Development / Offline Fallback:** `LocalDiskStorageProvider` writes UUID-named files to `server/uploads/` and serves them via `/uploads/:filename` with `X-Content-Type-Options: nosniff`.
   - **Tests:** `ImageStorageProvider` is cleanly mockable without network or disk side effects.

---

## 3. Consequences

- **Positive:** Zero S3 IAM/CORS misconfiguration risk, automatic CDN + WebP optimization on Cloudinary, and zero extra npm dependencies (`crypto` + native `fetch`).
- **Trade-off:** Render free-tier local disk is ephemeral, so `CLOUDINARY_*` environment variables must be configured in production for persistent uploads.
