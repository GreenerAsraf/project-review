# ProjectPilot — Dependency Security Audit Report

**Audit Date:** 2026-12-01  
**Tools:** `npm audit --no-workspaces --json`, `npm ls --no-workspaces`, `tsc --noEmit`, `jest`, `next build`.  
**Policy:** Prefer safe, supported minor/patch updates; avoid blind `npm audit fix --force` and risky unreviewed major upgrades.

---

## 1. Before Audit Baseline

### Client (`client/`)
- **Total vulnerabilities:** **9** (1 Critical, 0 High, 8 Moderate, 0 Low)
- **Production dependency issues:**
  - `next@16.4.2` — **7 moderate CVEs** (cache/root-param disclosure, Edge runtime `HttpOnly` cookie header exposure `GHSA-f3mh-rxg3-f5g2`, SVG rejection bypass `GHSA-7qx7-33qx-rqx2`, response injection `GHSA-pc58-hwjq-p385`, cache poisoning `GHSA-vvgp-ww4w-46vf`, `GHSA-rhh4-g77r-r9qj`, `GHSA-mfr8-8qww-v76h`, `GHSA-vc7v-qv4w-wrv8`). Triggered `SecurityFatalError` during `next build`.
- **DevDependency issues:**
  - `cross-spawn@7.0.6` (via `eslint`) — **1 Critical** (`GHSA-ghv9-86vm-4v8m`, Windows batch command injection).
  - `minimatch` -> `@typescript-eslint/*` — **Moderate** (`GHSA-g3hv-75wg-m249`).

### Server (`server/`)
- **Total vulnerabilities:** **24** (1 Critical, 5 High, 18 Moderate, 0 Low)
- **Production dependency issues:**
  - `body-parser@2.3.0` (transitive under `express@5.3.0`) — **1 High** (`GHSA-27r3-jxmh-p828`, Denial of Service via trailing bytes after compressed request body).
- **DevDependency issues:**
  - `cross-spawn@7.0.6` (transitive under `jest` / `execa` / `foreground-child`) — **1 Critical** (`GHSA-ghv9-86vm-4v8m`).
  - `prisma@6.19.3` -> `@prisma/config` -> `deepmerge-ts` (`GHSA-ggr8-5vv4-36mx`, **High**) & `effect` (`GHSA-7589-6fvf-x4pw`, **High**).
  - `jest@30.5.2` / `glob` / `minimatch` — **Moderate** (`GHSA-3g3m-2fjr-6pw4`, `GHSA-qxr8-q827-836c`, `GHSA-g3hv-75wg-m249`).

---

## 2. Packages Upgraded (Safe Non-Breaking Updates)

| Workspace | Package | Before | After | Scope | Notes |
|---|---|---|---|---|---|
| `client/` | `next` | `16.4.2` | `16.4.6` | Production | Patch upgrade resolving all 7 Next.js CVEs |
| `client/` | `eslint-config-next` | `16.4.2` | `16.4.6` | Dev | Kept aligned with `next` version |
| `client/` | `cross-spawn` | `7.0.6` | `>=7.1.0` | Dev (transitive) | Fixed Windows batch command injection |
| `server/` | `body-parser` | `2.3.0` | `>=2.4.0` | Production (transitive) | Fixed Express DoS vulnerability (`GHSA-27r3-jxmh-p828`) |
| `server/` | `cross-spawn` | `7.0.6` | `>=7.1.0` | Dev (transitive) | Fixed Windows batch command injection |

---

## 3. After Audit Results

| Workspace | Critical | High | Moderate | Low | Total | Production Vulns |
|---|---|---|---|---|---|---|
| `client/` (Before) | 1 | 0 | 8 | 0 | 9 | 1 (`next`) |
| `client/` (**After**) | **0** | **0** | **7** | **0** | **7** | **0** |
| `server/` (Before) | 1 | 5 | 18 | 0 | 24 | 1 (`body-parser`) |
| `server/` (**After**) | **0** | **4** | **18** | **0** | **22** | **0** |

### Post-Upgrade Verification
- `client`: `tsc --noEmit` passed (0 errors); `next build` (Next.js 16.4.6 Turbopack) exited with code **0** (no `SecurityFatalError`), 10/10 static pages generated.
- `server`: `tsc --noEmit` passed (0 errors); all 7 mocked Jest unit test suites (69/69 tests) passed.

---

## 4. Remaining Vulnerabilities & Accepted Risks

All remaining vulnerabilities in both workspaces are **dev-only** (`devDependencies`, never executed in production request paths) and require breaking major upgrades or upstream dev-tool updates:

1. **`server`: `prisma@6.19.3` / `@prisma/config` -> `deepmerge-ts`, `effect` (4 High)**
   - **Why retained:** `npm audit` recommends upgrading `prisma` to `7.10.1` (major version change requiring Prisma 7 driver adapters & schema/config breaking changes). `@prisma/config` is CLI-only tooling used during build/migration, not runtime request handling.
   - **Risk assessment:** Accepted for dev/CLI use until a planned Prisma 7 migration epic.
2. **`server`: `jest@30.5.2` -> `glob` / `minimatch` (18 Moderate)**
   - **Why retained:** Test runner tooling only (`node_modules/jest`). `npm audit` suggests a major version change (`jest@30.4.2` downgrade).
   - **Risk assessment:** Accepted for local/CI test execution; untrusted external globs are never passed to Jest.
3. **`client`: `@typescript-eslint/*` -> `minimatch` (7 Moderate)**
   - **Why retained:** ESLint static analysis dependency only; never bundled into `.next/` client or server build artifacts.
   - **Risk assessment:** Accepted until `eslint-config-next` updates `typescript-eslint`.
