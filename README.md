# EldoSpaces Backend (Phase 1)

NestJS 11 + TypeScript (strict) + MongoDB (Mongoose) REST API for the EldoSpaces property marketplace
(launch market: Eldoret, Uasin Gishu; data model is Kenya-wide). Base path: `/api/v1`. Currency KES, locale `en-KE`.

> **Status honesty:** see [docs/STATUS.md](docs/STATUS.md) for exactly what was run and verified, and what was not.

## Quick start

```bash
cp .env.example .env          # fill MONGODB_URI at minimum
npm ci
npm run start:dev             # http://localhost:3000/api/v1  (Swagger: /api/v1/docs, non-production only)
```

Requirements: Node 22+, a MongoDB 6+ (Atlas free tier is fine; a local `mongod` works too).
Transactions are **not** required: double-booking is prevented with a unique index (see Bookings).

| Command | What it does |
|---|---|
| `npm run build` / `npm start` | Compile to `dist/` / run compiled app |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Unit tests (no database needed) |
| `MONGODB_URI_TEST=mongodb://127.0.0.1:27017/eldospaces_test npm run test:e2e` | Full DB-backed API tests. **Drops that database.** Without the variable only the no-DB smoke tests run |
| `ALLOW_DEV_SEED=true MONGODB_URI=… npm run build && npm run seed` | Dev-only sample data (refuses production and `mongodb+srv` clusters unless explicitly overridden) |

There is no linter configured yet (see STATUS.md).

## Authentication design

No JWT in `localStorage`. Instead:

* **Opaque, server-stored sessions.** Login issues a 15-minute access token and a 30-day refresh token (TTLs configurable).
  Only SHA-256 hashes are stored (`sessions` collection). Revoking a session takes effect immediately.
* **HttpOnly cookies** `es_at` (path `/`) and `es_rt` (path `/api/v1/auth` only), `Secure` in production.
  Non-browser clients may use `Authorization: Bearer <accessToken>` (returned in the login body) and send the refresh token in the body of `POST /auth/refresh`.
* **Refresh rotation with reuse detection:** presenting an already-rotated refresh token revokes the session.
* **CSRF:** cookie-authenticated, state-changing requests must carry an `Origin` (or `Referer`) in `ALLOWED_ORIGINS`; cookie requests with no Origin are refused. CORS is allow-list only.
* **Password/reset/suspension/role change revoke sessions.** A suspended user is blocked on every request even with an old token (the guard re-reads the user each request).
* Passwords: Argon2id (19 MiB, t=2), min 10 chars with letters + digits. Login does a dummy hash for unknown emails (timing) and returns generic errors; register / forgot / resend never reveal whether an email exists.
* Email verification (24 h) and password reset (1 h) tokens are random, single-use and stored hashed.

### Google sign-in (ID-token flow)

The frontend uses Google Identity Services ("Sign in with Google" button) and posts the resulting **ID token** to `POST /auth/google`.
The server verifies signature, expiry, audience (`GOOGLE_CLIENT_ID`) and issuer with `google-auth-library`, requires `email_verified`, and keys identity on `sub`.
No client secret or redirect/callback URL is needed for this flow.

Account-linking rules:
* New Google identity + unknown email → new verified `seeker`.
* Email belongs to an existing **verified** password account → Google sign-in automatically links that Google identity to the existing account when the verified emails match. The existing password and account data are retained.
* Email belongs to an **unverified** password registration → the Google identity claims it; the password, pending tokens and sessions are wiped (defeats pre-registration "pre-hijacking").

**Get Google credentials:** Google Cloud Console → *APIs & Services* → *OAuth consent screen* (External) → *Credentials* → *Create credentials → OAuth client ID → Web application*.
Add your frontend origins under *Authorized JavaScript origins* (`http://localhost:5173`, `https://app.your-domain`). Copy the Client ID into `GOOGLE_CLIENT_ID` (backend) and the frontend's Google button config.

### Roles
`seeker` (default for every registration) → `owner` / `agent` via `POST /users/me/activate-lister` (requires verified email; grants listing rights only, never a badge).
`admin` / `superadmin` can only be granted by a superadmin (`PATCH /admin/users/:id/role`). Bootstrap the first superadmin by setting `role` directly in MongoDB once:
`db.users.updateOne({email:"you@…"},{$set:{role:"superadmin"}})` — there is intentionally no API path to create one.

## Endpoint map (all under `/api/v1`)

| Area | Endpoints |
|---|---|
| Auth | `POST auth/register · verify-email · resend-verification · login · google · google/link · refresh · logout · forgot-password · reset-password · change-password`, `GET auth/me` |
| Users | `GET users/me`, `PATCH users/me` (name/phone/photo only), `POST users/me/activate-lister` |
| Listings | `GET listings` (search), `GET listings/:idOrSlug`, `GET listings/mine`, `GET listings/:id/manage`, `POST listings`, `PATCH listings/:id`, `POST listings/:id/publish`, `PATCH listings/:id/status`, `POST listings/:id/reconfirm`, `DELETE listings/:id`, `POST listings/:id/report` |
| Uploads | `POST uploads/listing-image` (owners/agents/admins; magic-byte sniffed) |
| Leads | `POST leads` (authenticated, 5/min/IP), `GET leads`, `PATCH leads/:id/status` |
| Bookings | `POST bookings`, `GET bookings/my · host · :id`, `GET bookings/availability/:listingId?from&to`, `POST bookings/:id/respond · cancel · complete` |
| Favorites | `GET favorites`, `POST/DELETE favorites/:listingId` |
| Saved searches | `GET/POST saved-searches`, `PATCH saved-searches/:id/alerts`, `DELETE saved-searches/:id` |
| Verification | `POST verifications` (multipart `documents`), `GET verifications/my`, `POST verifications/:id/resubmit`, `GET verifications/:id/documents/:docId` |
| Admin | `GET admin/stats · users · users/:id · listings · reports · bookings · audit-logs · verifications`, `PATCH admin/users/:id/status · role`, `PATCH admin/listings/:id/moderation · featured`, `PATCH admin/reports/:id`, `POST admin/verifications/:id/review`, `POST admin/verifications/purge-expired` (superadmin) |
| Ops | `GET health` |

Errors use one envelope: `{ statusCode, code, message, requestId, timestamp, path }`. Lists return `{ items, meta: { total, page, limit, totalPages } }` (max `limit` 50).

## Key business rules (all enforced server-side)

* **Listings:** category↔transaction matrix (apartment/house/commercial: rent|sale, bedsetter: rent, land: sale, short_stay: short_stay) and price-period rules. Clients cannot send `listerId`, status, moderation, verification, counters or `featured` (rejected, not ignored). Drafts are private; `publish` is an explicit action. Public search only returns `available` + `approved`. Images must come from `POST /uploads/listing-image` (own Cloudinary account / dev local path).
* **Moderation gate:** `LISTING_REQUIRES_APPROVAL=false` (default) auto-approves on publish; set `true` to hold every published listing for admin approval. *Policy note:* edits to an already-approved listing are not re-moderated; decide whether you want that before launch.
* **Freshness:** `isStale` is computed (no scheduler needed): true when `lastAvailabilityCheck` is older than 21 days. `POST listings/:id/reconfirm` resets it. Stale listings stay visible with the flag.
* **Exact address:** stored with `select:false`, absent from every public DTO. Only the owner/admin "manage" view returns it; an admin read is audited (`listing.address_view`). No seeker-facing disclosure endpoint exists in Phase 1 (a `contacted` lead does **not** unlock it) — add one only with an explicit owner-consent rule.
* **Leads:** always created as `new_enquiry`; title/owner derived from the listing; allowed transitions are enforced (`new_enquiry→contacted→viewing_arranged/outcome_recorded→closed`; closed is final); `inquiriesCount` increments only after the lead is stored.
* **Bookings (requests only, no payments):** server computes nights, nightly rate, cleaning fee and total; dates validated in Kenya time; guest capacity and min-nights enforced; hosts accept/decline. Accepting reserves one `booking_nights` document per night under a **unique `(listingId, night)` index**, so two concurrent accepts for overlapping dates cannot both succeed; cancel releases the nights. `paymentStatus` is fixed to `not_collected`; there are no payment endpoints and nothing sets a deposit as paid.
* **Verification:** documents go to **private GridFS** (no public URL), PDF/JPEG/PNG/WebP only (content sniffed), streamed through authenticated endpoints; admin views are audited; reviewers cannot review their own submission; badges (`isPropertyVerified`, `isVerified`) are set only by an approved review.
* **Audit log:** append-only (schema blocks update/delete). Records role changes, suspensions, moderation, verification decisions, document views, booking state changes, admin listing edits, password changes. Secrets/tokens/documents are scrubbed from metadata.
* **Saved searches** persist filters and an `alertsEnabled` preference only. **No alert emails are sent in Phase 1.**

## Environment variables
See `.env.example` (placeholders only). Production **refuses to start** unless: `MONGODB_URI`, `GOOGLE_CLIENT_ID`, `CLOUDINARY_*` are set, `EMAIL_PROVIDER=resend` with `EMAIL_API_KEY` (or `EMAIL_PROVIDER=uniflow` with `UNIFLOW_API_KEY`), and `FRONTEND_URL`/`ALLOWED_ORIGINS` are `https://`. The `console` email provider (prints verification links to the log) is rejected in production.
No Africa's Talking or M-Pesa variables exist by design.

### Cookies and domains
Cookies work out of the box when the API and frontend are **same-site** (e.g. `app.eldospaces.co.ke` + `api.eldospaces.co.ke`; set `COOKIE_DOMAIN=.eldospaces.co.ke`).
If they are on unrelated domains (e.g. `*.vercel.app` + `*.onrender.com`), browsers drop `SameSite=Lax` cookies on API calls: set `COOKIE_SAMESITE=none` (HTTPS only) — and expect third-party-cookie restrictions in some browsers. A custom domain with sibling subdomains is the robust choice.

## Deployment (low cost)
1. **Database:** MongoDB Atlas free (M0) cluster; create a DB user, allow your host's egress IPs, copy the SRV URI to `MONGODB_URI`.
2. **API host:** any Node host (Render, Railway, Fly.io, a small VPS). Build `npm ci && npm run build`, start `npm start`, health check `/api/v1/health`. Terminate TLS at the platform (the app trusts one proxy hop in production for correct client IPs / rate limiting).
3. **Indexes:** production does not auto-build indexes on every boot. For the first deploy run once with `AUTO_INDEX=true`, then unset it. Unique indexes (email, googleSubject, slug, booking nights) are what guarantee correctness — verify they exist before taking traffic.
4. **Images:** free Cloudinary account → `CLOUDINARY_*`. **Email:** Uniflow (`EMAIL_PROVIDER=uniflow`, `UNIFLOW_BASE_URL`, `UNIFLOW_API_KEY`) or Resend (`EMAIL_PROVIDER=resend`, `EMAIL_API_KEY`, `EMAIL_FROM`) with a verified sending domain.
5. **Rate limiting** is in-memory per instance: run a single instance, or move the Throttler store to Redis before scaling horizontally.
6. **Backups:** Atlas M0 has no automated backups. Schedule `mongodump --uri "$MONGODB_URI" --gzip --archive=eldospaces-$(date +%F).gz` (daily, stored off-host and encrypted), and test `mongorestore --gzip --archive=… --nsInclude='eldospaces.*'` against a scratch cluster. Upgrade to a paid tier for continuous backup once you hold real customer data. Note the dump contains private verification documents (GridFS `private_docs.*`) — treat it as sensitive.

## Data protection (technical measures only — not legal advice)
Personal data processed: name, email, optional phone, hashed password, Google subject id, enquiry contact details, booking guest details, verification documents (ID/title deeds), audit metadata. Processors: MongoDB Atlas (database + documents), Cloudinary (public listing photos only), Uniflow or Resend (transactional email), Google (sign-in).
Verification documents are retained 90 days after a final decision (constant `DOCUMENT_RETENTION_DAYS` in `verifications.service.ts`, a **proposed** default), after which `POST /admin/verifications/purge-expired` (superadmin) deletes them; run it on a schedule. Have counsel confirm retention periods, lawful basis, ODPC registration and breach procedures under the Data Protection Act 2019 before launch.

## Extension points (deliberately not built)
* **Payments (M-Pesa etc.):** add a separate `payments` collection keyed by booking, with provider transaction reference (unique), idempotency key, callback signature/IP validation, reconciliation job, refunds and balance handling; only a validated callback may move a booking's `paymentStatus`. Booking code never calls a provider today.
* **Saved-search alerts:** a scheduled job over `saved_searches` where `alertsEnabled`, with a per-user "last sent" cursor, using the existing `EmailService`.
* **Phone OTP / QR login / agencies:** out of scope for Phase 1; no routes or config exist.

## Troubleshooting
* *Server exits with "Invalid configuration"* — production env incomplete; the message lists what is missing.
* *Login works in Postman but not the browser* — Origin not in `ALLOWED_ORIGINS`, or cross-site cookie issue (see Cookies).
* *409 ACCOUNT_LINK_REQUIRED on Google sign-in* — this Google identity is already linked to another account; sign in with that linked account or contact support if it was linked in error.
* *No verification email in dev* — with `EMAIL_PROVIDER=console` the link is printed in the server log.
* *Search with `q` returns nothing* — the text index is built on first start (`autoIndex`); wait for it or build indexes manually.
#   E L D O S P A C E S _ A P I  
 