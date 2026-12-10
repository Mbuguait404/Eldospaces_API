import { loadConfig } from './configuration';

const prodEnv = {
  NODE_ENV: 'production', MONGODB_URI: 'mongodb://x', FRONTEND_URL: 'https://eldospaces.example', ALLOWED_ORIGINS: 'https://eldospaces.example',
  GOOGLE_CLIENT_ID: 'id', EMAIL_PROVIDER: 'resend', EMAIL_API_KEY: 'k', CLOUDINARY_CLOUD_NAME: 'c', CLOUDINARY_API_KEY: 'k', CLOUDINARY_API_SECRET: 's',
} as NodeJS.ProcessEnv;

describe('config validation', () => {
  it('requires MONGODB_URI', () => expect(() => loadConfig({ NODE_ENV: 'development' } as any)).toThrow(/MONGODB_URI/));
  it('accepts a complete production config', () => expect(loadConfig(prodEnv).isProd).toBe(true));
  it('rejects the console email provider in production', () => expect(() => loadConfig({ ...prodEnv, EMAIL_PROVIDER: 'console' })).toThrow(/console/));
  it('requires UNIFLOW_API_KEY for the uniflow provider in production', () => expect(() => loadConfig({ ...prodEnv, EMAIL_PROVIDER: 'uniflow' })).toThrow(/UNIFLOW_API_KEY/));
  it('accepts the uniflow provider in production when the key is set', () => expect(loadConfig({ ...prodEnv, EMAIL_PROVIDER: 'uniflow', UNIFLOW_API_KEY: 'k' }).email.provider).toBe('uniflow'));
  it('rejects unknown email providers', () => expect(() => loadConfig({ ...prodEnv, EMAIL_PROVIDER: 'smtp' })).toThrow(/EMAIL_PROVIDER/));
  it('defaults the uniflow base url and strips trailing slashes', () => {
    expect(loadConfig({ NODE_ENV: 'development', MONGODB_URI: 'mongodb://x' } as any).uniflow.baseUrl).toBe('https://smsapi.solby.io');
    expect(loadConfig({ NODE_ENV: 'development', MONGODB_URI: 'mongodb://x', UNIFLOW_BASE_URL: 'https://uniflow.test/' } as any).uniflow.baseUrl).toBe('https://uniflow.test');
  });
  it('defaults the email logo to the frontend asset and allows an override', () => {
    expect(loadConfig({ NODE_ENV: 'development', MONGODB_URI: 'mongodb://x' } as any).email.logoUrl).toBe('http://localhost:5173/assets/LOGO%20WHITE.png');
    expect(loadConfig({ NODE_ENV: 'development', MONGODB_URI: 'mongodb://x', EMAIL_LOGO_URL: 'https://cdn.test/logo.png' } as any).email.logoUrl).toBe('https://cdn.test/logo.png');
  });
  it('rejects non-https origins in production', () => expect(() => loadConfig({ ...prodEnv, ALLOWED_ORIGINS: 'http://evil.test' })).toThrow(/https/));
  it('requires Google client id and Cloudinary in production', () => {
    expect(() => loadConfig({ ...prodEnv, GOOGLE_CLIENT_ID: '' })).toThrow(/GOOGLE_CLIENT_ID/);
    expect(() => loadConfig({ ...prodEnv, CLOUDINARY_API_SECRET: '' })).toThrow(/CLOUDINARY/);
  });
  it('allows console email in development', () => expect(loadConfig({ NODE_ENV: 'development', MONGODB_URI: 'mongodb://x' } as any).email.provider).toBe('console'));
});
