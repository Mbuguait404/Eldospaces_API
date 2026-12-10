/**
 * Pipeline smoke test WITHOUT a database: the Mongoose connection is replaced by a stub so we can verify
 * module wiring (DI), global guards, validation, CORS/origin protection and the error format.
 * Database-backed behaviour is covered by test/marketplace.e2e-spec.ts (requires MongoDB).
 */
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://stub/none';
process.env.FRONTEND_URL = 'http://localhost:5173';
process.env.THROTTLE_DISABLED = 'true';

import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { loadConfig } from '../src/config/configuration';

const stubModel = (name: string) => ({ modelName: name, findOne: () => ({ lean: async () => null, select() { return this; } }), exists: async () => null });
const fakeConnection = { readyState: 1, models: {}, db: {}, model: (name: string) => stubModel(name), on() {}, once() {}, close: async () => {} };

describe('HTTP pipeline (no database)', () => {
  let app: INestApplication;
  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(getConnectionToken()).useValue(fakeConnection)
      .compile();
    app = mod.createNestApplication();
    configureApp(app, loadConfig());
    await app.init();
  });
  afterAll(async () => { await app?.close(); });
  const http = () => request(app.getHttpServer());

  it('serves health', async () => { const r = await http().get('/api/v1/health'); expect(r.status).toBe(200); expect(r.body.status).toBe('ok'); });
  it('adds a request id and security headers', async () => {
    const r = await http().get('/api/v1/health');
    expect(r.headers['x-request-id']).toBeTruthy();
    expect(r.headers['x-powered-by']).toBeUndefined();
    expect(r.headers['x-content-type-options']).toBe('nosniff');
  });
  it('requires authentication on protected routes', async () => {
    for (const [m, p] of [['get', '/api/v1/auth/me'], ['get', '/api/v1/favorites'], ['get', '/api/v1/leads'], ['get', '/api/v1/leads/my'], ['post', '/api/v1/leads'], ['get', '/api/v1/conversations'], ['post', '/api/v1/conversations'], ['get', '/api/v1/bookings/my'], ['get', '/api/v1/admin/stats'], ['post', '/api/v1/listings']] as const) {
      const r = await (http() as any)[m](p);
      expect([m, p, r.status]).toEqual([m, p, 401]);
      expect(r.body.code).toBeDefined();
    }
  });
  it('rejects garbage bearer tokens', async () => { expect((await http().get('/api/v1/favorites').set('Authorization', 'Bearer nope')).status).toBe(401); });
  it('validates public search query params', async () => {
    expect((await http().get('/api/v1/listings?limit=500')).status).toBe(400);
    expect((await http().get('/api/v1/listings?sort=password')).status).toBe(400);
    expect((await http().get('/api/v1/listings?category=castle')).status).toBe(400);
    expect((await http().get('/api/v1/listings?unknownFilter=1')).status).toBe(400);
  });
  it('rejects unexpected / privileged fields on registration (mass assignment)', async () => {
    const r = await http().post('/api/v1/auth/register').send({ name: 'Eve', email: 'eve@example.com', password: 'Passw0rd!!x', role: 'superadmin' });
    expect(r.status).toBe(400);
  });
  it('enforces password policy', async () => {
    expect((await http().post('/api/v1/auth/register').send({ name: 'Eve', email: 'eve@example.com', password: 'short1' })).status).toBe(400);
    expect((await http().post('/api/v1/auth/register').send({ name: 'Eve', email: 'eve@example.com', password: 'onlyletterspassword' })).status).toBe(400);
    expect((await http().post('/api/v1/auth/register').send({ name: 'Eve', email: 'not-an-email', password: 'Passw0rd!!x' })).status).toBe(400);
  });
  it('does not expose OTP routes', async () => {
    expect((await http().post('/api/v1/auth/otp/request').send({})).status).toBe(404);
    expect((await http().post('/api/v1/auth/login-otp').send({})).status).toBe(404);
  });
  it('rejects invalid ids before touching the database', async () => {
    expect((await http().get('/api/v1/bookings/availability/not-an-id?from=2027-01-01&to=2027-01-05')).status).toBe(400);
  });
  it('rejects cross-origin state changes that carry cookies', async () => {
    const r = await http().post('/api/v1/auth/logout').set('Cookie', 'es_at=abc').set('Origin', 'https://evil.example');
    expect(r.status).toBe(403);
    const r2 = await http().post('/api/v1/auth/logout').set('Cookie', 'es_at=abc'); // cookies but no Origin
    expect(r2.status).toBe(403);
  });
  it('does not reflect disallowed origins in CORS', async () => {
    const r = await http().options('/api/v1/listings').set('Origin', 'https://evil.example').set('Access-Control-Request-Method', 'GET');
    expect(r.headers['access-control-allow-origin']).toBeUndefined();
    const ok = await http().options('/api/v1/listings').set('Origin', 'http://localhost:5173').set('Access-Control-Request-Method', 'GET');
    expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(ok.headers['access-control-allow-credentials']).toBe('true');
  });
  it('returns the standard error envelope without stack traces', async () => {
    const r = await http().get('/api/v1/nope');
    expect(r.status).toBe(404);
    expect(Object.keys(r.body).sort()).toEqual(['code', 'message', 'path', 'requestId', 'statusCode', 'timestamp']);
    expect(JSON.stringify(r.body)).not.toMatch(/at .*\.ts/);
  });
});
