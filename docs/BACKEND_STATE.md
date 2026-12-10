# EldoSpaces Backend State Report

**Assessed on:** 2026-12-02  
**Location:** `api/` (`eldospaces-backend` v0.1.0 — NestJS 11, TypeScript strict, Mongoose 9 / MongoDB)

## Summary

The Phase 1 backend API (`/api/v1`) is **implemented, compiles cleanly, and passes all 34 unit tests**, with a fresh build in `api/dist/` (compiled 2026-12-02 21:13; `api/src/` and `api/test/` last modified 2026-10-28). However, it is **not production-ready or connected to the frontend yet**:
- The 30 database-backed end-to-end tests have still never been run against a real MongoDB instance.
- The frontend (`client/`) still runs on local in-memory seed data and `localStorage` with zero calls to `/api/v1`.
- Tracked credential files/lines exist in Git (`api/.env.example` lines 39–40 and `api/atlas-credentials.env`).

---

## 1. Implemented Architecture (`api/src/`)

Configured in `api/src/app.module.ts` and `api/src/main.ts` (Swagger UI enabled outside production at `/api/v1/docs`):

- **Auth & Sessions (`auth/`, `users/`):** Opaque SHA-256 hashed server-side sessions, HttpOnly cookies (`es_at`, `es_rt`), refresh-token rotation with reuse detection, Argon2id password hashing, email verification/reset tokens, Google ID-token sign-in & linking, role progression (`seeker` -> `owner`/`agent`, `admin`/`superadmin`).
- **Marketplace Core (`listings/`, `uploads/`, `leads/`, `bookings/`, `favorites/`, `saved-searches/`):**
  - Listings with category/transaction matrix, moderation gate, 21-day staleness flag, and `select:false` `exactAddress`.
  - Listing image uploads with magic-byte sniffing, Cloudinary integration, and local-disk dev fallback.
  - Lead enquiries with state-machine transitions (`new_enquiry` -> `contacted` -> `viewing_arranged`/`outcome_recorded` -> `closed`).
  - Short-stay booking requests with unique `(listingId, night)` index guard against double-booking (no payment processing in Phase 1).
  - Favorites and persisted saved searches (no alert emails sent in Phase 1).
- **Trust, Admin & Ops (`verifications/`, `admin/`, `audit-logs/`, `notifications/`, `health/`, `config/`, `scripts/seed-dev.ts`):**
  - Private GridFS storage for verification documents with audited admin reads.
  - Append-only audit log schema with metadata scrubbing.
  - Email abstraction (`console` in dev/test; `resend` required in production).
  - Global validation (`whitelist` + `forbidNonWhitelisted`), Helmet, CORS allow-list, Origin CSRF guard, per-IP rate limiting (in-memory), and `GET /api/v1/health`.

---

## 2. Verification & Test Results (Run 2026-12-02)

| Check | Command | Result | Details |
|---|---|---|---|
| Typecheck | `npm run typecheck` | **Pass** | `tsc -p tsconfig.json --noEmit` exited cleanly with 0 errors. |
| Unit tests | `npm test` | **Pass (34/34)** | All 6 suites passed: `listings.logic.spec.ts`, `config/configuration.spec.ts`, `uploads/file-type.util.spec.ts`, `bookings/bookings.logic.spec.ts`, `leads/leads.logic.spec.ts`, `audit-logs/audit-logs.service.spec.ts`. |
| E2E smoke (no DB) | `npm run test:e2e` (`test/smoke.e2e-spec.ts`) | **Blocked in sandbox (12/12 failed)** | Failed with `connect EACCES 127.0.0.1:<port>` due to sandbox loopback socket restrictions. Per `api/docs/STATUS.md`, these 12 HTTP pipeline tests pass outside socket restrictions. |
| E2E full (DB-backed) | `npm run test:e2e` (`test/marketplace.e2e-spec.ts`) | **Skipped (30/30)** | `MONGODB_URI_TEST` was not set. Per `api/docs/STATUS.md`, this suite has **never been run against a real MongoDB**, so DB-dependent behavior (unique indexes, double-booking guard, text search, GridFS, `select:false` fields, Google claim path) remains unverified. |

---

## 3. Environment & Security Status

### Current `api/.env` (Development)
- `NODE_ENV=development`
- `PORT=4000`
- `API_PREFIX=api/v1`
- `FRONTEND_URL=http://localhost:3000`
- `ALLOWED_ORIGINS=http://localhost:3000,http://localhost:5173`
- `EMAIL_PROVIDER=console`
- `LISTING_REQUIRES_APPROVAL=false`
- **Populated:** `MONGODB_URI`, `EMAIL_API_KEY`, `EMAIL_FROM`, `COOKIE_DOMAIN`, `COOKIE_SAMESITE`, TTL/byte limits.
- **Empty:** `GOOGLE_CLIENT_ID`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` (Google Sign-In and live Cloudinary uploads are unconfigured/untested).

### Security & Pre-Launch Gaps
1. **Tracked credentials in Git:** `api/.env.example` (lines 39–40) contains leftover database credentials, and both `api/.env.example` and `api/atlas-credentials.env` are tracked in Git (`066331b initial commit`).
2. **Untested external integrations:** No live calls verified against MongoDB Atlas (via e2e), Resend, Cloudinary, or Google Sign-In.
3. **Production readiness (`api/docs/SECURITY_AND_DEPLOYMENT_CHECKLIST.md`):** No linter/formatter configured, rate limiting is in-memory per instance, and owner deployment steps (Atlas cluster/allow-list, index build, superadmin DB bootstrap, scheduled verification purge, backups) are incomplete.

---

## 4. Frontend Integration Status

- **Phase 1 integration implemented:** the client uses the API for authentication, listings, enquiries, booking requests, favourites, saved searches, and admin moderation.
- Authentication uses HttpOnly cookie sessions. Listing creation is gated to active owner/agent roles, and public listing UI respects the API's omission of private contact and exact-address fields.
- The client does not collect short-stay payments. Booking submissions remain requests until the host accepts; payment terms are arranged directly.
- No migration or seed writes were made. Fixture import is blocked until specific reviewed listings, a verified owner mapping, and approved images are confirmed.
- See `api/docs/INTEGRATION.md` for current endpoint contracts, migration boundaries, and remaining validation.

---

## 5. Recommended Next Actions

1. **Rotate and untrack credentials:** Remove lines 39–40 from `api/.env.example`, remove `api/atlas-credentials.env` from Git tracking, and rotate the exposed Atlas database password.
2. **Run DB-backed E2E tests:** Execute `MONGODB_URI_TEST=mongodb://127.0.0.1:27017/eldospaces_test npm run test:e2e` against a disposable MongoDB 6+ instance and resolve any failures.
3. **Configure remaining dev/prod integrations:** Set `GOOGLE_CLIENT_ID` and `CLOUDINARY_*` if testing those flows, and use `EMAIL_PROVIDER=resend` for production.
4. **Validate frontend integration:** Exercise verified account creation/login, lister activation, uploads, listing moderation, and booking requests against a configured local API. Run the database-backed e2e suite when a disposable test MongoDB is available.
