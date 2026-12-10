# Frontend integration report

**State: Phase 1 frontend integration is implemented; end-to-end production validation is pending.** The React client uses the NestJS API for cookie-based authentication, public and lister listing data, enquiry and booking requests, favourites, saved searches, and admin moderation. No database migration or seed writes were performed.

## Authentication and access behavior

- The client uses `credentials: 'include'` for HttpOnly `es_at`/`es_rt` cookies and attempts one session refresh after a `401`.
- Registration, email verification, login, lister activation, session restore, and logout use the API. Roles are read from the server; clients cannot grant themselves admin access.
- Listing creation prompts for sign-in and lister activation when needed. The wizard is only opened for an active backend owner or agent account; server authorization remains authoritative.
- Google sign-in is not wired in this phase.
- Configure `VITE_API_BASE_URL` for the API origin. The default is `http://localhost:4000/api/v1`; local Vite runs on port 3000.

## Data migration safety

- No frontend fixtures have been imported. Demo accounts, sample leads, bookings, and fake payment records are not production data.
- The live API was read-only checked and returned five public listings. No listing writes were made.
- Any fixture-to-database import remains blocked until listings are explicitly selected, a real owner account is confirmed, and every image is reviewed and uploaded through the API. Import as drafts for moderation; never run the development seed script against a live database.

## Contract mapping (frontend concept → API)
| Frontend need | API | Notes |
|---|---|---|
| Browse/search | `GET /listings?q&county&town&estate&transactionType&category&minPrice&maxPrice&bedrooms&bathrooms&furnishing&verified&guests&sort=relevance|newest|price_asc|price_desc&page&limit` | `limit` ≤ 50. Returns public DTO with `isStale`, `lister{id,name,isVerified,role}`, `location{county,town,estate,lat,lng,landmark}` |
| Listing page | `GET /listings/:idOrSlug` | No `exactAddress`, ever |
| Listing wizard | `POST /listings` (draft) → image uploads → `PATCH /listings/:id` → `POST /listings/:id/publish` | Do **not** send `listerId`, `status`, `isPropertyVerified`, `isListerVerified`, `featured` (400). Images: upload via `POST /uploads/listing-image` (multipart `file`) and send back `{url,publicId}` |
| Lister dashboard | `GET /listings/mine`, `PATCH /listings/:id/status`, `POST /listings/:id/reconfirm`, `DELETE /listings/:id` | Delete archives published listings |
| CRM | `GET /leads`, `PATCH /leads/:id/status {status,outcome?,notes?,viewingAt?}` | Fields: `listingTitle,seekerName,seekerEmail,seekerPhone,contactChannel,message,status,outcome,viewingAt,notes` |
| Contact form | `POST /leads {listingId,name,email|phone,contactChannel?,message?,viewingAt?}` | Requires a signed-in user; always starts `new_enquiry` |
| Favourites | `GET /favorites` → `{listingIds, items}`; `POST/DELETE /favorites/:listingId` | |
| Saved searches | `GET/POST /saved-searches {title,filters,alertsEnabled}`, `PATCH …/:id/alerts`, `DELETE` | Persisted only — do not show "alerts will be emailed" in Phase 1 |
| Short-stay booking | `GET /bookings/availability/:listingId?from&to`, `POST /bookings {listingId,checkIn,checkOut,guests,…}` | UI copy must say **request**, not confirmed/paid. Totals shown client-side are estimates; the response is authoritative |
| Guest bookings / host inbox | `GET /bookings/my`, `GET /bookings/host`, `POST /bookings/:id/respond|cancel|complete` | |
| Report listing | `POST /listings/:id/report {reason,details?}` | reasons: scam, inaccurate, unavailable, duplicate, inappropriate, other |
| Verification | `POST /verifications` (multipart `type`, `listingId?`, `documents[]`), `GET /verifications/my`, `POST …/:id/resubmit` | Statuses: pending_review, verified, rejected, resubmission_required |
| Admin dashboard | `GET /admin/stats` → `{listings,bookings,verifications}` counts; users, listings, reports, bookings, verifications, audit-logs lists | Role-gated server-side |

## Remaining validation

- Exercise verified account creation/login, lister activation, file uploads, listing publication, and admin moderation against a configured local API without using production credentials.
- The client maps server listing fields into legacy UI types. Public responses omit exact addresses and lister phone numbers; the UI therefore uses the secure enquiry form unless the API explicitly provides contact details.
- Booking endpoints create requests only. Phase 1 does not collect payments or confirm reservations, and saved-search alerts are stored but not emailed.
- Fixture import is intentionally not implemented until a verified owner mapping and approved listing/image selection are provided.
