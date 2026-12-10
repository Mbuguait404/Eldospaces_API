# Security & deployment checklist

Tick each item yourself before go-live. "Code" = implemented in this repo (code-reviewed; DB-backed behaviour still needs the e2e run, see STATUS.md). "Owner" = action only you can take.

## Before first production deploy
- [ ] **Owner** Run the DB e2e suite against a scratch MongoDB and get it green (`docs/STATUS.md`).
- [ ] **Owner** Create Atlas cluster, DB user (least privilege, own database only), IP allow-list. Copy URI → `MONGODB_URI` (platform secret store, never git).
- [ ] **Owner** Google OAuth Web client with your production origin; set `GOOGLE_CLIENT_ID`.
- [ ] **Owner** Uniflow (`EMAIL_PROVIDER=uniflow`, `UNIFLOW_BASE_URL`, `UNIFLOW_API_KEY`) or Resend (`EMAIL_PROVIDER=resend`, `EMAIL_API_KEY`, `EMAIL_FROM`) with a verified sending domain. Send a real verification email end-to-end.
- [ ] **Owner** Cloudinary account; `CLOUDINARY_*`. Do one real image upload and confirm the returned URL is accepted by `POST /listings`.
- [ ] **Owner** `FRONTEND_URL` and `ALLOWED_ORIGINS` set to exact `https://` origins (no wildcards).
- [ ] **Owner** Same-site custom domains for web + API (or `COOKIE_SAMESITE=none` and accept the trade-off).
- [ ] **Owner** Build indexes once (`AUTO_INDEX=true` first boot), then unset. Confirm unique indexes on `users.email`, `users.googleSubject`, `listings.slug`, `booking_nights(listingId,night)`.
- [ ] **Owner** Create the first superadmin directly in the database (no API route exists for this by design).
- [ ] **Owner** Decide `LISTING_REQUIRES_APPROVAL` (true recommended while you build trust) and whether edits to approved listings should be re-moderated.
- [ ] **Owner** Never run the seed against production (it refuses `NODE_ENV=production` and `mongodb+srv` URIs; keep it that way).
- [ ] **Owner** Backups scheduled and a restore tested (README → Deployment → Backups).
- [ ] **Owner** Schedule `POST /admin/verifications/purge-expired` (superadmin credentials via a secure job) and have counsel confirm retention; register/assess obligations under the Data Protection Act 2019.
- [ ] **Owner** Single API instance, or move rate limiting to a shared store.

## Implemented controls (Code)
- [x] Fail-fast production config; `console` email provider refused in production; HTTPS-only origins in production.
- [x] Opaque hashed sessions, short access TTL, refresh rotation + reuse detection, revocation on logout / password change / reset / suspension / role change.
- [x] HttpOnly + Secure cookies, Origin-based CSRF check, allow-list CORS, `helmet`, `x-powered-by` off.
- [x] Argon2id; generic auth responses; dummy hash on unknown email; single-use hashed reset/verify tokens.
- [x] Google ID-token verification (sig/aud/iss/exp, `email_verified`, `sub` identity); no auto-linking of verified accounts; unverified-claim path.
- [x] Global validation: whitelist + `forbidNonWhitelisted`, bounded pagination, enum-only sort, ObjectId checks, regex-escaped text filters (no client-built Mongo filters).
- [x] Resource-level authorization on listings, leads, bookings, favorites, saved searches, verifications; role guards on admin; superadmin-only privileged role changes; no self role/status change.
- [x] Public DTO allow-lists; `exactAddress`, `passwordHash`, token fields `select:false`.
- [x] Upload content sniffing (magic bytes), size limits, private GridFS for documents, `nosniff` + `no-store` + attachment on document responses, own-account image allow-list.
- [x] Rate limits: auth 5/min, enquiries 5/min, reports 5/min, bookings 10/min, uploads 30/min, global 120/min (per IP).
- [x] Append-only audit log with secret scrubbing; every admin document view audited.
- [x] Double-booking prevented by unique index; no payment code or endpoints.
- [x] Structured error envelope, no stack traces to clients, request-id correlation (`X-Request-Id`).

## Known limitations
- In-memory rate limiter; no account lockout beyond rate limiting.
- No malware scanning of uploaded documents.
- Audit-log append-only is enforced in application code (schema hooks), not by database permissions; for stronger guarantees give the app's DB user no delete rights on `audit_logs`, or ship logs to external storage.
- Verification documents live in the same database as everything else (GridFS) — fine for early volume, revisit with an object store + signed expiring URLs at scale.
