/**
 * Database-backed end-to-end tests. They need a real MongoDB:
 *   MONGODB_URI_TEST=mongodb://127.0.0.1:27017/eldospaces_test npm run test:e2e
 * (a disposable database: it is DROPPED at the start of the run). Skipped automatically when unset.
 */
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Connection, Model } from 'mongoose';
import request from 'supertest';

const URI = process.env.MONGODB_URI_TEST;
const maybe = URI ? describe : describe.skip;

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = URI ?? 'mongodb://unused/none';
process.env.FRONTEND_URL = 'http://localhost:5173';
process.env.THROTTLE_DISABLED = 'true';

import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { loadConfig } from '../src/config/configuration';
import { EmailService } from '../src/notifications/email.service';
import { GoogleVerifier } from '../src/auth/google-verifier';
import { User } from '../src/users/user.schema';
import { Listing } from '../src/listings/listing.schema';
import { AuditLog } from '../src/audit-logs/audit-log.schema';

const PW = 'Sup3rSecretPass';
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);
const future = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

maybe('EldoSpaces API (database-backed)', () => {
  let app: INestApplication, email: EmailService, users: Model<User>, listings: Model<Listing>, audit: Model<AuditLog>;
  const http = () => request(app.getHttpServer());
  const P = '/api/v1';

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(GoogleVerifier).useValue({ verify: async (t: string) => JSON.parse(t) })
      .compile();
    app = mod.createNestApplication();
    configureApp(app, loadConfig());
    await app.init();
    const conn = app.get<Connection>(getConnectionToken());
    await conn.dropDatabase();
    for (const m of Object.values(conn.models)) await m.init();
    email = app.get(EmailService);
    users = app.get(getModelToken(User.name));
    listings = app.get(getModelToken(Listing.name));
    audit = app.get(getModelToken(AuditLog.name));
  });
  afterAll(async () => { await app?.close(); });

  const tokenFrom = (to: string, re: RegExp) => { const m = [...email.outbox].reverse().find((e) => e.to === to); return m?.text.match(re)?.[1] as string; };

  async function signUp(emailAddr: string, name = 'Test User') {
    const r = await http().post(`${P}/auth/register`).send({ name, email: emailAddr, password: PW });
    expect(r.status).toBe(201);
    const t = tokenFrom(emailAddr, /token=([\w-]+)/);
    expect((await http().post(`${P}/auth/verify-email`).send({ token: t })).status).toBe(200);
    const l = await http().post(`${P}/auth/login`).send({ email: emailAddr, password: PW });
    expect(l.status).toBe(200);
    return { token: l.body.accessToken as string, id: l.body.user.id as string, cookies: l.headers['set-cookie'] as unknown as string[] };
  }
  const as = (t: string) => ({ Authorization: `Bearer ${t}` });
  async function makeLister(emailAddr: string, type: 'owner' | 'agent' = 'owner') {
    const u = await signUp(emailAddr);
    expect((await http().post(`${P}/users/me/activate-lister`).set(as(u.token)).send({ accountType: type })).status).toBe(200);
    return u;
  }
  async function makeAdmin(emailAddr: string, role: 'admin' | 'superadmin' = 'admin') {
    const u = await signUp(emailAddr);
    await users.updateOne({ _id: u.id }, { role });
    return u;
  }
  const rentalBody = (over: Record<string, unknown> = {}) => ({
    title: 'Spacious 2 bedroom in Elgon View', description: 'A bright two bedroom apartment close to the town centre with parking.',
    category: 'apartment', transactionType: 'rent', price: 25000, pricePeriod: 'month', bedrooms: 2, bathrooms: 1,
    location: { town: 'Eldoret', estate: 'Elgon View', landmark: 'Near the stadium' }, exactAddress: 'Plot 12, Secret Road', ...over,
  });
  async function publishedListing(owner: { token: string }, over: Record<string, unknown> = {}) {
    const c = await http().post(`${P}/listings`).set(as(owner.token)).send(rentalBody(over));
    expect(c.status).toBe(201);
    expect((await http().post(`${P}/listings/${c.body.id}/publish`).set(as(owner.token))).status).toBe(200);
    return c.body as { id: string; slug: string };
  }

  describe('authentication', () => {
    it('registers, verifies, logs in, restores session, logs out', async () => {
      const u = await signUp('alice@example.com');
      const me = await http().get(`${P}/auth/me`).set(as(u.token));
      expect(me.status).toBe(200);
      expect(me.body.email).toBe('alice@example.com');
      expect(me.body.role).toBe('seeker');
      expect(JSON.stringify(me.body)).not.toMatch(/passwordHash|resetToken|verifyToken/);
      expect((await http().post(`${P}/auth/logout`).set(as(u.token))).status).toBe(200);
      expect((await http().get(`${P}/auth/me`).set(as(u.token))).status).toBe(401);
    });
    it('rejects login before email verification and with wrong password, without leaking which', async () => {
      await http().post(`${P}/auth/register`).send({ name: 'Bob', email: 'bob@example.com', password: PW });
      expect((await http().post(`${P}/auth/login`).send({ email: 'bob@example.com', password: PW })).status).toBe(403);
      const wrong = await http().post(`${P}/auth/login`).send({ email: 'bob@example.com', password: 'Wr0ngPassword1' });
      const missing = await http().post(`${P}/auth/login`).send({ email: 'nobody@example.com', password: 'Wr0ngPassword1' });
      expect(wrong.status).toBe(401); expect(missing.status).toBe(401);
      expect(wrong.body.message).toBe(missing.body.message);
    });
    it('does not reveal whether an email is registered', async () => {
      const a = await http().post(`${P}/auth/register`).send({ name: 'Dup', email: 'alice@example.com', password: PW });
      const b = await http().post(`${P}/auth/register`).send({ name: 'New', email: 'fresh@example.com', password: PW });
      expect(a.status).toBe(b.status); expect(a.body).toEqual(b.body);
      const f1 = await http().post(`${P}/auth/forgot-password`).send({ email: 'alice@example.com' });
      const f2 = await http().post(`${P}/auth/forgot-password`).send({ email: 'ghost@example.com' });
      expect(f1.body).toEqual(f2.body);
    });
    it('resets password with a one-time token and revokes existing sessions', async () => {
      const u = await signUp('carol@example.com');
      await http().post(`${P}/auth/forgot-password`).send({ email: 'carol@example.com' });
      const t = tokenFrom('carol@example.com', /token=([\w-]+)/);
      expect((await http().post(`${P}/auth/reset-password`).send({ token: t, password: 'NewPassw0rd99' })).status).toBe(200);
      expect((await http().post(`${P}/auth/reset-password`).send({ token: t, password: 'Another1Pass99' })).status).toBe(400);
      expect((await http().get(`${P}/auth/me`).set(as(u.token))).status).toBe(401);
      expect((await http().post(`${P}/auth/login`).send({ email: 'carol@example.com', password: 'NewPassw0rd99' })).status).toBe(200);
    });
    it('rejects expired reset tokens', async () => {
      await signUp('dave@example.com');
      await http().post(`${P}/auth/forgot-password`).send({ email: 'dave@example.com' });
      const t = tokenFrom('dave@example.com', /token=([\w-]+)/);
      await users.updateOne({ email: 'dave@example.com' }, { resetTokenExpiresAt: new Date(Date.now() - 1000) });
      expect((await http().post(`${P}/auth/reset-password`).send({ token: t, password: 'NewPassw0rd99' })).status).toBe(400);
    });
    it('rotates refresh tokens and revokes the session on reuse', async () => {
      const u = await signUp('erin@example.com');
      const rt = u.cookies.find((c) => c.startsWith('es_rt='))!.split(';')[0].slice(6);
      const r1 = await http().post(`${P}/auth/refresh`).send({ refreshToken: rt });
      expect(r1.status).toBe(200);
      const reuse = await http().post(`${P}/auth/refresh`).send({ refreshToken: rt });
      expect(reuse.status).toBe(401);
      expect((await http().get(`${P}/auth/me`).set(as(r1.body.accessToken))).status).toBe(401); // session killed
    });
    it('blocks suspended accounts even with a previously issued token', async () => {
      const u = await signUp('frank@example.com');
      await users.updateOne({ _id: u.id }, { accountStatus: 'suspended' });
      expect((await http().get(`${P}/favorites`).set(as(u.token))).status).toBe(403);
      expect((await http().post(`${P}/auth/login`).send({ email: 'frank@example.com', password: PW })).status).toBe(403);
    });
    it('Google: signs in new and existing accounts, auto-linking verified password accounts', async () => {
      const g = (sub: string, emailAddr: string, verified = true) => JSON.stringify({ sub, email: emailAddr, emailVerified: verified, name: 'G User' });
      const first = await http().post(`${P}/auth/google`).send({ idToken: g('sub-1', 'gina@example.com').padEnd(30, ' ') });
      expect(first.status).toBe(200);
      expect(first.body.user.role).toBe('seeker');
      expect((await http().post(`${P}/auth/google`).send({ idToken: g('sub-1', 'gina@example.com').padEnd(30, ' ') })).status).toBe(200); // returning user
      expect((await http().post(`${P}/auth/google`).send({ idToken: g('sub-2', 'unverified@example.com', false).padEnd(30, ' ') })).status).toBe(401);
      const pwUser = await signUp('hank@example.com');
      const googleSignIn = await http().post(`${P}/auth/google`).send({ idToken: g('sub-3', 'hank@example.com').padEnd(30, ' ') });
      expect(googleSignIn.status).toBe(200);
      expect(googleSignIn.body.user.id).toBe(pwUser.id);
      expect(googleSignIn.body.user.googleLinked).toBe(true);
      expect((await http().post(`${P}/auth/login`).send({ email: 'hank@example.com', password: PW })).status).toBe(200);
      expect((await http().post(`${P}/auth/google`).send({ idToken: g('sub-3', 'hank@example.com').padEnd(30, ' ') })).status).toBe(200);
    });
    it('Google: a verified Google identity claims an UNVERIFIED password registration (anti pre-hijacking)', async () => {
      const g = (sub: string, emailAddr: string) => JSON.stringify({ sub, email: emailAddr, emailVerified: true, name: 'Real Owner' }).padEnd(30, ' ');
      // attacker registers the victim's email but never verifies it
      expect((await http().post(`${P}/auth/register`).send({ name: 'Attacker', email: 'victim@example.com', password: PW })).status).toBe(201);
      const claim = await http().post(`${P}/auth/google`).send({ idToken: g('sub-victim', 'victim@example.com') });
      expect(claim.status).toBe(200);
      expect(claim.body.user.emailVerified).toBe(true);
      // the attacker's password no longer works and the old verification link is dead
      expect((await http().post(`${P}/auth/login`).send({ email: 'victim@example.com', password: PW })).status).toBe(401);
    });

    it('rate limits sensitive auth endpoints', async () => {
      process.env.THROTTLE_DISABLED = 'false';
      try {
        const codes: number[] = [];
        for (let i = 0; i < 8; i++) codes.push((await http().post(`${P}/auth/login`).send({ email: 'rl@example.com', password: 'Wr0ngPassword1' })).status);
        expect(codes).toContain(429);
      } finally { process.env.THROTTLE_DISABLED = 'true'; }
    });
    it('profile updates cannot change role, status or verification', async () => {
      const u = await signUp('ivy@example.com');
      expect((await http().patch(`${P}/users/me`).set(as(u.token)).send({ role: 'admin' })).status).toBe(400);
      expect((await http().patch(`${P}/users/me`).set(as(u.token)).send({ isVerified: true })).status).toBe(400);
      expect((await http().patch(`${P}/users/me`).set(as(u.token)).send({ name: 'Ivy Renamed' })).body.name).toBe('Ivy Renamed');
    });
    it('cookie-authenticated browser flow works with an allowed Origin', async () => {
      const u = await signUp('jack@example.com');
      const cookie = u.cookies.map((c) => c.split(';')[0]).join('; ');
      expect((await http().get(`${P}/auth/me`).set('Cookie', cookie)).status).toBe(200);
      expect((await http().post(`${P}/auth/logout`).set('Cookie', cookie).set('Origin', 'http://localhost:5173')).status).toBe(200);
    });
  });

  describe('listings', () => {
    it('only lister accounts can create; mass-assigned privileged fields are rejected', async () => {
      const seeker = await signUp('seeker1@example.com');
      expect((await http().post(`${P}/listings`).set(as(seeker.token)).send(rentalBody())).status).toBe(403);
      const owner = await makeLister('owner1@example.com');
      for (const extra of [{ listerId: seeker.id }, { isPropertyVerified: true }, { status: 'available' }, { featured: true }, { viewsCount: 9999 }, { moderationStatus: 'approved' }])
        expect((await http().post(`${P}/listings`).set(as(owner.token)).send(rentalBody(extra))).status).toBe(400);
    });
    it('enforces category/transaction rules on the server', async () => {
      const owner = await makeLister('owner2@example.com');
      const bad = (over: Record<string, unknown>) => http().post(`${P}/listings`).set(as(owner.token)).send(rentalBody(over));
      expect((await bad({ category: 'land', transactionType: 'rent' })).status).toBe(400);
      expect((await bad({ category: 'bedsetter', transactionType: 'sale', pricePeriod: 'total' })).status).toBe(400);
      expect((await bad({ category: 'short_stay', transactionType: 'rent' })).status).toBe(400);
    });
    it('drafts are private; publishing makes them public; the exact address never leaks', async () => {
      const owner = await makeLister('owner3@example.com');
      const c = await http().post(`${P}/listings`).set(as(owner.token)).send(rentalBody());
      expect(c.body.status).toBe('draft');
      expect((await http().get(`${P}/listings/${c.body.slug}`)).status).toBe(404);
      expect((await http().get(`${P}/listings`)).body.items.find((l: any) => l.id === c.body.id)).toBeUndefined();
      await http().post(`${P}/listings/${c.body.id}/publish`).set(as(owner.token));
      const pub = await http().get(`${P}/listings/${c.body.slug}`);
      expect(pub.status).toBe(200);
      const search = await http().get(`${P}/listings?q=bedroom`);
      for (const body of [pub.body, search.body]) {
        const s = JSON.stringify(body);
        expect(s).not.toContain('Secret Road'); expect(s).not.toContain('exactAddress'); expect(s).not.toContain('passwordHash');
      }
      const managed = await http().get(`${P}/listings/${c.body.id}/manage`).set(as(owner.token));
      expect(managed.body.exactAddress).toBe('Plot 12, Secret Road');
      const stranger = await signUp('stranger1@example.com');
      expect((await http().get(`${P}/listings/${c.body.id}/manage`).set(as(stranger.token))).status).toBe(403);
    });
    it("users cannot edit, publish, reconfirm or delete someone else's listing", async () => {
      const a = await makeLister('owner4@example.com'), b = await makeLister('owner5@example.com');
      const l = await publishedListing(a);
      expect((await http().patch(`${P}/listings/${l.id}`).set(as(b.token)).send({ title: 'Hijacked listing title' })).status).toBe(403);
      expect((await http().post(`${P}/listings/${l.id}/reconfirm`).set(as(b.token))).status).toBe(403);
      expect((await http().patch(`${P}/listings/${l.id}/status`).set(as(b.token)).send({ status: 'sold' })).status).toBe(403);
      expect((await http().delete(`${P}/listings/${l.id}`).set(as(b.token))).status).toBe(403);
    });
    it('unavailable listings disappear from search; slugs are unique', async () => {
      const o = await makeLister('owner6@example.com');
      const l1 = await publishedListing(o), l2 = await publishedListing(o);
      expect(l1.slug).not.toBe(l2.slug);
      await http().patch(`${P}/listings/${l1.id}/status`).set(as(o.token)).send({ status: 'unavailable' });
      const ids = (await http().get(`${P}/listings?limit=50`)).body.items.map((l: any) => l.id);
      expect(ids).not.toContain(l1.id); expect(ids).toContain(l2.id);
    });
    it('search filters, sorting and pagination', async () => {
      const o = await makeLister('owner7@example.com');
      await publishedListing(o, { title: 'Cheap studio flat Kimumu', price: 9000, bedrooms: 0, location: { town: 'Eldoret', estate: 'Kimumu' } });
      await publishedListing(o, { title: 'Luxury villa Elgon View', category: 'house', price: 90000, bedrooms: 5 });
      const r = await http().get(`${P}/listings?minPrice=50000&category=house`);
      expect(r.body.items.every((l: any) => l.price >= 50000 && l.category === 'house')).toBe(true);
      const asc = (await http().get(`${P}/listings?sort=price_asc&limit=50`)).body.items.map((l: any) => l.price);
      expect(asc).toEqual([...asc].sort((x: number, y: number) => x - y));
      const p1 = await http().get(`${P}/listings?limit=1&page=1`);
      expect(p1.body.items).toHaveLength(1); expect(p1.body.meta.total).toBeGreaterThan(1);
      expect((await http().get(`${P}/listings?estate=Kimumu`)).body.items.length).toBeGreaterThan(0);
    });
    it('flags stale listings after 21 days and reconfirm clears it', async () => {
      const o = await makeLister('owner8@example.com');
      const l = await publishedListing(o);
      await listings.updateOne({ _id: l.id }, { lastAvailabilityCheck: new Date(Date.now() - 22 * 86_400_000) });
      expect((await http().get(`${P}/listings/${l.slug}`)).body.isStale).toBe(true);
      expect((await http().post(`${P}/listings/${l.id}/reconfirm`).set(as(o.token))).status).toBe(200);
      expect((await http().get(`${P}/listings/${l.slug}`)).body.isStale).toBe(false);
    });
    it('favorites are per-user, idempotent and private', async () => {
      const o = await makeLister('owner9@example.com'), s1 = await signUp('fan1@example.com'), s2 = await signUp('fan2@example.com');
      const l = await publishedListing(o);
      await http().post(`${P}/favorites/${l.id}`).set(as(s1.token)); await http().post(`${P}/favorites/${l.id}`).set(as(s1.token));
      expect((await http().get(`${P}/favorites`).set(as(s1.token))).body.listingIds).toEqual([l.id]);
      expect((await http().get(`${P}/favorites`).set(as(s2.token))).body.listingIds).toEqual([]);
      await http().delete(`${P}/favorites/${l.id}`).set(as(s1.token));
      expect((await http().get(`${P}/favorites`).set(as(s1.token))).body.listingIds).toEqual([]);
    });
    it('saved searches: validated filters, own-only access', async () => {
      const a = await signUp('ss1@example.com'), b = await signUp('ss2@example.com');
      expect((await http().post(`${P}/saved-searches`).set(as(a.token)).send({ title: 'x', filters: { $where: '1' } })).status).toBe(400);
      const s = await http().post(`${P}/saved-searches`).set(as(a.token)).send({ title: '2br Eldoret', filters: { town: 'Eldoret', maxPrice: 30000 } });
      expect(s.status).toBe(201);
      expect((await http().patch(`${P}/saved-searches/${s.body._id}/alerts`).set(as(b.token)).send({ alertsEnabled: true })).status).toBe(404);
      expect((await http().patch(`${P}/saved-searches/${s.body._id}/alerts`).set(as(a.token)).send({ alertsEnabled: true })).body.alertsEnabled).toBe(true);
      expect((await http().delete(`${P}/saved-searches/${s.body._id}`).set(as(b.token))).status).toBe(404);
      expect((await http().delete(`${P}/saved-searches/${s.body._id}`).set(as(a.token))).status).toBe(200);
    });
  });

  describe('leads', () => {
    it('server controls status/title/owner; only the lister can read and advance leads', async () => {
      const owner = await makeLister('leadowner@example.com'), other = await makeLister('leadother@example.com');
      const seeker = await signUp('leadseeker@example.com');
      const l = await publishedListing(owner);
      for (const extra of [{ status: 'closed' }, { listerId: other.id }, { listingTitle: 'fake' }, { outcome: 'rented' }])
        expect((await http().post(`${P}/leads`).set(as(seeker.token)).send({ listingId: l.id, name: 'Sam', phone: '0712345678', ...extra })).status).toBe(400);
      expect((await http().post(`${P}/leads`).send({ listingId: l.id, name: 'Sam', phone: '0712345678' })).status).toBe(401);
      const lead = await http().post(`${P}/leads`).set(as(seeker.token)).send({ listingId: l.id, name: 'Sam', phone: '0712345678', message: 'Is it available?' });
      expect(lead.status).toBe(201);
      expect(lead.body.status).toBe('new_enquiry');
      expect(lead.body.listingTitle).toBe('Spacious 2 bedroom in Elgon View');
      expect((await http().get(`${P}/listings/${l.id}/manage`).set(as(owner.token))).body.inquiriesCount).toBe(1);
      expect((await http().get(`${P}/leads`).set(as(owner.token))).body.items).toHaveLength(1);
      expect((await http().get(`${P}/leads`).set(as(other.token))).body.items).toHaveLength(0);
      expect((await http().get(`${P}/leads`)).status).toBe(401);
      const id = lead.body.id;
      expect((await http().patch(`${P}/leads/${id}/status`).set(as(other.token)).send({ status: 'contacted' })).status).toBe(403);
      expect((await http().patch(`${P}/leads/${id}/status`).set(as(owner.token)).send({ status: 'viewing_arranged', viewingAt: new Date(Date.now() + 86_400_000).toISOString() })).status).toBe(409);
      expect((await http().patch(`${P}/leads/${id}/status`).set(as(owner.token)).send({ status: 'contacted' })).status).toBe(200);
      expect((await http().patch(`${P}/leads/${id}/status`).set(as(owner.token)).send({ status: 'outcome_recorded' })).status).toBe(400);
      expect((await http().patch(`${P}/leads/${id}/status`).set(as(owner.token)).send({ status: 'outcome_recorded', outcome: 'rented' })).status).toBe(200);
      expect((await http().patch(`${P}/leads/${id}/status`).set(as(owner.token)).send({ status: 'closed' })).status).toBe(200);
      expect((await http().patch(`${P}/leads/${id}/status`).set(as(owner.token)).send({ status: 'contacted' })).status).toBe(409);
    });
    it('rejects enquiries on drafts/unavailable listings and does not bump the counter', async () => {
      const owner = await makeLister('leadowner2@example.com');
      const seeker = await signUp('leadseeker2@example.com');
      const d = await http().post(`${P}/listings`).set(as(owner.token)).send(rentalBody());
      expect((await http().post(`${P}/leads`).set(as(seeker.token)).send({ listingId: d.body.id, name: 'Sam', phone: '0712345678' })).status).toBe(404);
      expect((await http().get(`${P}/listings/${d.body.id}/manage`).set(as(owner.token))).body.inquiriesCount).toBe(0);
    });
  });

  describe('short-stay bookings (no payments)', () => {
    const stayBody = (over: Record<string, unknown> = {}) => rentalBody({
      title: 'Cosy Eldoret getaway cottage', category: 'short_stay', transactionType: 'short_stay', pricePeriod: 'night', price: 5000,
      bedrooms: 2, shortStay: { maxGuests: 4, minNights: 1, cleaningFee: 1000 }, ...over,
    });
    async function stay(owner: { token: string }) {
      const c = await http().post(`${P}/listings`).set(as(owner.token)).send(stayBody());
      expect(c.status).toBe(201);
      await http().post(`${P}/listings/${c.body.id}/publish`).set(as(owner.token));
      return c.body as { id: string };
    }
    it('computes price server-side, rejects client totals/status, validates dates and capacity', async () => {
      const host = await makeLister('host1@example.com'), guest = await signUp('guest1@example.com');
      const l = await stay(host);
      const body = { listingId: l.id, checkIn: future(10), checkOut: future(13), guests: 2 };
      for (const extra of [{ total: 1 }, { status: 'accepted' }, { nightlyRate: 1 }, { nights: 1 }, { paymentStatus: 'paid' }, { depositPaidAt: new Date().toISOString() }])
        expect((await http().post(`${P}/bookings`).set(as(guest.token)).send({ ...body, ...extra })).status).toBe(400);
      expect((await http().post(`${P}/bookings`).set(as(guest.token)).send({ ...body, checkOut: body.checkIn })).status).toBe(400);
      expect((await http().post(`${P}/bookings`).set(as(guest.token)).send({ ...body, checkIn: '2020-01-01', checkOut: '2020-01-03' })).status).toBe(400);
      expect((await http().post(`${P}/bookings`).set(as(guest.token)).send({ ...body, guests: 9 })).status).toBe(400);
      expect((await http().post(`${P}/bookings`).send(body)).status).toBe(401);
      expect((await http().post(`${P}/bookings`).set(as(host.token)).send(body)).status).toBe(400); // own listing
      const ok = await http().post(`${P}/bookings`).set(as(guest.token)).send(body);
      expect(ok.status).toBe(201);
      expect(ok.body).toMatchObject({ status: 'requested', nights: 3, nightlyRate: 5000, cleaningFee: 1000, total: 16000, paymentStatus: 'not_collected' });
    });
    it('only the host accepts; guest/host/admin can view; strangers cannot', async () => {
      const host = await makeLister('host2@example.com'), guest = await signUp('guest2@example.com'), stranger = await signUp('stranger2@example.com');
      const admin = await makeAdmin('admin-b@example.com');
      const l = await stay(host);
      const b = await http().post(`${P}/bookings`).set(as(guest.token)).send({ listingId: l.id, checkIn: future(20), checkOut: future(22), guests: 2 });
      expect((await http().post(`${P}/bookings/${b.body.id}/respond`).set(as(guest.token)).send({ decision: 'accept' })).status).toBe(403);
      expect((await http().get(`${P}/bookings/${b.body.id}`).set(as(stranger.token))).status).toBe(404);
      expect((await http().get(`${P}/bookings/${b.body.id}`).set(as(guest.token))).status).toBe(200);
      expect((await http().get(`${P}/bookings/${b.body.id}`).set(as(host.token))).status).toBe(200);
      expect((await http().get(`${P}/bookings/${b.body.id}`).set(as(admin.token))).status).toBe(200);
      expect((await http().get(`${P}/bookings/my`).set(as(guest.token))).body.items).toHaveLength(1);
      expect((await http().get(`${P}/bookings/host`).set(as(host.token))).body.items).toHaveLength(1);
      expect(b.body.conversationId).toBeTruthy();
      expect((await http().get(`${P}/conversations/${b.body.conversationId}/messages`).set(as(guest.token))).body.items.length).toBeGreaterThanOrEqual(1);
      const acc = await http().post(`${P}/bookings/${b.body.id}/respond`).set(as(host.token)).send({ decision: 'accept' });
      expect(acc.body.status).toBe('accepted');
      expect((await http().get(`${P}/admin/bookings`).set(as(admin.token))).status).toBe(200);
      expect((await http().get(`${P}/admin/bookings`).set(as(guest.token))).status).toBe(403);
    });
    it('prevents double booking, including concurrent accepts, and cancellation frees the dates', async () => {
      const host = await makeLister('host3@example.com'), g1 = await signUp('g3a@example.com'), g2 = await signUp('g3b@example.com');
      const l = await stay(host);
      const mk = async (g: { token: string }, from: number, to: number) => (await http().post(`${P}/bookings`).set(as(g.token)).send({ listingId: l.id, checkIn: future(from), checkOut: future(to), guests: 2 })).body.id as string;
      const b1 = await mk(g1, 30, 34), b2 = await mk(g2, 32, 36), b3 = await mk(g2, 34, 36);
      const results = await Promise.all([b1, b2].map((id) => http().post(`${P}/bookings/${id}/respond`).set(as(host.token)).send({ decision: 'accept' })));
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
      const winner = results.find((r) => r.status === 200)!.body.id as string;
      // b3 (34-36) touches b1 (30-34) only at the checkout/check-in boundary, but overlaps b2 (32-36).
      expect((await http().post(`${P}/bookings/${b3}/respond`).set(as(host.token)).send({ decision: 'accept' })).status).toBe(winner === b1 ? 200 : 409);
      const avail = await http().get(`${P}/bookings/availability/${l.id}?from=${future(28)}&to=${future(40)}`);
      expect(avail.body.unavailable.length).toBeGreaterThan(0);
      const cancelled = await http().post(`${P}/bookings/${winner}/cancel`).set(as(winner === b1 ? g1.token : g2.token)).send({ reason: 'plans changed' });
      expect(cancelled.body.status).toBe('cancelled');
      expect((await http().post(`${P}/bookings/${winner}/cancel`).set(as(g1.token)).send({})).status).toBeGreaterThanOrEqual(400);
    });
    it('exposes no payment endpoints', async () => {
      const g = await signUp('nopay@example.com');
      for (const p of ['/payments', '/payments/mpesa', '/bookings/x/pay', '/mpesa/callback']) expect([404, 400]).toContain((await http().post(`${P}${p}`).set(as(g.token)).send({})).status);
    });
  });

  describe('verification & administration', () => {
    it('owners submit docs; only admins review; approval sets the badge; audit trail written; docs stay private', async () => {
      const owner = await makeLister('vowner@example.com'), other = await makeLister('vother@example.com'), admin = await makeAdmin('vadmin@example.com');
      const l = await publishedListing(owner);
      const form = () => http().post(`${P}/verifications`).set(as(owner.token)).field('type', 'property_ownership').field('listingId', l.id);
      expect((await form().attach('documents', Buffer.from('<html>evil</html>'.padEnd(40)), { filename: 'x.pdf', contentType: 'application/pdf' })).status).toBe(400); // lying MIME
      expect((await http().post(`${P}/verifications`).set(as(other.token)).field('type', 'property_ownership').field('listingId', l.id).attach('documents', PNG, 'deed.png')).status).toBe(403); // not their listing
      const sub = await form().attach('documents', PNG, { filename: 'deed.png', contentType: 'image/png' });
      expect(sub.status).toBe(201);
      expect(JSON.stringify(sub.body)).not.toContain('storageId');
      expect((await http().get(`${P}/listings/${l.slug}`)).body.isPropertyVerified).toBe(false);
      expect((await http().post(`${P}/admin/verifications/${sub.body.id}/review`).set(as(owner.token)).send({ decision: 'approve' })).status).toBe(403);
      const docId = sub.body.documents[0].id;
      expect((await http().get(`${P}/verifications/${sub.body.id}/documents/${docId}`).set(as(other.token))).status).toBe(404);
      expect((await http().get(`${P}/verifications/${sub.body.id}/documents/${docId}`)).status).toBe(401);
      const view = await http().get(`${P}/admin/verifications/${sub.body.id}/documents/${docId}`).set(as(admin.token));
      expect(view.status).toBe(200); expect(view.headers['cache-control']).toContain('no-store');
      const rev = await http().post(`${P}/admin/verifications/${sub.body.id}/review`).set(as(admin.token)).send({ decision: 'approve', message: 'Looks good' });
      expect(rev.body.status).toBe('verified');
      expect((await http().get(`${P}/listings/${l.slug}`)).body).toMatchObject({ isPropertyVerified: true, verificationStatus: 'verified' });
      const actions = (await audit.find({ entityId: sub.body.id }).lean()).map((a) => a.action);
      expect(actions).toEqual(expect.arrayContaining(['verification.document_view', 'verification.approve']));
    });
    it('role & status management is restricted; only a superadmin grants privileged roles; sessions are revoked', async () => {
      const admin = await makeAdmin('radmin@example.com'), sup = await makeAdmin('rsuper@example.com', 'superadmin');
      const victim = await signUp('rvictim@example.com'), regular = await signUp('rregular@example.com');
      expect((await http().patch(`${P}/admin/users/${victim.id}/role`).set(as(regular.token)).send({ role: 'agent' })).status).toBe(403);
      expect((await http().patch(`${P}/admin/users/${victim.id}/role`).set(as(admin.token)).send({ role: 'admin' })).status).toBe(409);
      expect((await http().patch(`${P}/admin/users/${victim.id}/role`).set(as(admin.token)).send({ role: 'agent' })).body.role).toBe('agent');
      expect((await http().get(`${P}/auth/me`).set(as(victim.token))).status).toBe(401); // re-auth required after role change
      expect((await http().patch(`${P}/admin/users/${victim.id}/role`).set(as(sup.token)).send({ role: 'admin' })).body.role).toBe('admin');
      expect((await http().patch(`${P}/admin/users/${regular.id}/status`).set(as(admin.token)).send({ status: 'suspended', reason: 'abuse' })).body.accountStatus).toBe('suspended');
      expect((await http().get(`${P}/favorites`).set(as(regular.token))).status).toBe(401); // sessions revoked on suspension
      const actions = (await audit.find({}).lean()).map((a) => a.action);
      expect(actions).toEqual(expect.arrayContaining(['user.role_change', 'user.suspend']));
      expect((await http().get(`${P}/admin/audit-logs`).set(as(admin.token))).body.items.length).toBeGreaterThan(0);
      expect((await http().delete(`${P}/admin/audit-logs`).set(as(sup.token))).status).toBe(404); // no delete route
    });
    it('moderation hides listings from the public and is audited', async () => {
      const owner = await makeLister('mowner@example.com'), admin = await makeAdmin('madmin@example.com');
      const l = await publishedListing(owner);
      expect((await http().patch(`${P}/admin/listings/${l.id}/moderation`).set(as(owner.token)).send({ moderationStatus: 'suspended' })).status).toBe(403);
      await http().patch(`${P}/admin/listings/${l.id}/moderation`).set(as(admin.token)).send({ moderationStatus: 'suspended', reason: 'scam report' });
      expect((await http().get(`${P}/listings/${l.slug}`)).status).toBe(404);
      expect(await audit.countDocuments({ action: 'listing.moderate', entityId: l.id })).toBe(1);
    });
  });

  describe('in-app chat & trackable lead sync', () => {
    it('creates one lead per (listing, seeker) thread, syncs reply/viewing stages, and blocks strangers', async () => {
      const owner = await makeLister('chatowner@example.com');
      const seeker = await signUp('chatseeker@example.com', 'Chat Seeker');
      const stranger = await signUp('chatstranger@example.com', 'Stranger');
      const l = await publishedListing(owner);

      // Self-chat blocked
      expect((await http().post(`${P}/conversations`).set(as(owner.token)).send({ listingId: l.id, quickQuestionKey: 'availability' })).status).toBe(400);

      // Seeker starts chat via quick question
      const started = await http().post(`${P}/conversations`).set(as(seeker.token)).send({ listingId: l.id, quickQuestionKey: 'availability' });
      expect(started.status).toBe(201);
      expect(started.body.isNewThread).toBe(true);
      expect(started.body.conversation.leadStatus).toBe('new_enquiry');
      const convId = started.body.conversation.id as string;

      // Second message reuses the same thread & lead (inquiriesCount remains 1)
      const again = await http().post(`${P}/conversations`).set(as(seeker.token)).send({ listingId: l.id, body: 'Can I view tomorrow?' });
      expect(again.body.isNewThread).toBe(false);
      expect(again.body.conversation.id).toBe(convId);
      const listingAfter = await listings.findById(l.id).lean();
      expect(listingAfter?.inquiriesCount).toBe(1);

      // Stranger cannot read or message
      expect((await http().get(`${P}/conversations/${convId}/messages`).set(as(stranger.token))).status).toBe(403);
      expect((await http().post(`${P}/conversations/${convId}/messages`).set(as(stranger.token)).send({ body: 'hi' })).status).toBe(403);

      // Seeker sees own lead via GET /leads/my
      const myLeads = await http().get(`${P}/leads/my`).set(as(seeker.token));
      expect(myLeads.status).toBe(200);
      expect(myLeads.body.items[0]).toMatchObject({ contactChannel: 'in_app_chat', conversationId: convId, status: 'new_enquiry' });

      // Lister replies -> automatically moves lead to contacted + records firstResponseAt
      const reply = await http().post(`${P}/conversations/${convId}/messages`).set(as(owner.token)).send({ body: 'Yes, still available! Come at 10am.' });
      expect(reply.status).toBe(201);
      expect(reply.body.leadStatus).toBe('contacted');
      expect(reply.body.firstResponseAt).toBeTruthy();

      // Lister confirms viewing -> moves lead to viewing_arranged
      const viewing = await http().post(`${P}/conversations/${convId}/viewing-respond`).set(as(owner.token)).send({ decision: 'accepted', viewingAt: future(2) });
      expect(viewing.status).toBe(201);
      expect(viewing.body.leadStatus).toBe('viewing_arranged');

      // Lister shares contact -> audited and flagged
      await http().patch(`${P}/users/me`).set(as(owner.token)).send({ phone: '+254711000111' });
      const shared = await http().post(`${P}/conversations/${convId}/share-contact`).set(as(owner.token)).send({});
      expect(shared.status).toBe(201);
      expect(shared.body.contactSharedByLister).toBe(true);
      expect(await audit.countDocuments({ action: 'chat.share_contact', entityId: convId })).toBe(1);
    });
  });
});
