# Verification status (as of 2026-10-28)

## Actually run and observed in this environment

| Check | Result |
|---|---|
| `npm run typecheck` (strict) | clean |
| `npm run build` | succeeds |
| `npm test` (unit) | **34 / 34 pass** (6 suites: config validation, file-type sniffing, lead transitions, booking pricing/state machine, listing rules + image allow-list, audit log) |
| `npm run test:e2e` without a database | **12 / 12 smoke tests pass** (real HTTP pipeline: auth guard, validation/mass-assignment rejection, CORS, CSRF Origin check, error envelope, no OTP routes) |
| `npm audit --omit=dev` | 0 known vulnerabilities |

## NOT run — needs a real MongoDB

`test/marketplace.e2e-spec.ts` (30 tests: register/verify/login/refresh-reuse, Google linking, listings & search, leads, bookings incl. concurrent accepts, verification & admin, audit) is **written but has never been executed**. This sandbox's network allowlist blocks the MongoDB binary download and has no Docker, so no database was available.

Evidence it had not run before: it exposed a real defect (verification `documents` had no per-item `_id`, so stored documents could not be re-opened). That is fixed in `verification.schema.ts`, but expect more small failures on the first real run. To run it:

```bash
# any MongoDB 6+; the database is DROPPED
MONGODB_URI_TEST=mongodb://127.0.0.1:27017/eldospaces_test npm run test:e2e
```

Treat **all database-dependent behaviour as unverified** until that passes: unique-index behaviour, the double-booking guard, text search/sorting, GridFS storage, Mongoose `select:false` handling, and Google sign-in/linking paths.

## Defects found and fixed during this review
1. Google sign-in blocked the real owner when an attacker had pre-registered (unverified) their email → unverified accounts are now claimable by a verified Google identity (credentials/sessions wiped); verified existing accounts are automatically linked when the Google email matches.
2. Verification documents lacked `_id` (see above).
3. Listing `images[].url` accepted any `https` URL → now restricted to the app's own Cloudinary account (or the dev local path outside production), with unit tests.
4. `POST listings/:id/report` did not validate the id (would 500).
5. Reactivating a suspended user who never verified their email made them `active`; they now return to `pending_verification`.

## Not done / known gaps
* **The frontend was not available**, so none of it is integrated and no frontend code was changed. See `INTEGRATION.md` for the contract the frontend must adopt. Field names follow the spec's types; they have **not** been compared to the real frontend.
* No linter/formatter configured.
* Swagger is served only when not in production (`/api/v1/docs`).
* Saved-search alert emails, payments, phone OTP, QR login, agencies: intentionally absent (Phase 1).
* Rate limiting is per-process memory.
* Edits to an already-approved listing are not re-moderated (policy decision needed).
* No Cloudinary/Resend/Google live calls were made (no credentials); those code paths are untested against the real services. The Cloudinary path signs `folder`+`timestamp` and posts to the image upload API — confirm with one real upload.
* Nothing has been deployed.
