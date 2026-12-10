export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'staging' | 'production';
  isProd: boolean;
  port: number;
  apiPrefix: string;
  mongodbUri: string;
  frontendUrl: string;
  allowedOrigins: string[];
  google: { clientId?: string };
  accessTokenTtlSec: number;
  refreshTokenTtlSec: number;
  cookieDomain?: string;
  cookieSameSite: 'lax' | 'strict' | 'none';
  email: { provider: 'console' | 'resend' | 'uniflow'; from: string; apiKey?: string; logoUrl: string };
  uniflow: { baseUrl: string; apiKey?: string };
  cloudinary: { cloudName?: string; apiKey?: string; apiSecret?: string };
  upload: { maxImageBytes: number; maxDocBytes: number };
  listingRequiresApproval: boolean;
  logLevel: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const nodeEnv = (env.NODE_ENV ?? 'development') as AppConfig['nodeEnv'];
  const isProd = nodeEnv === 'production';
  const frontendUrl = env.FRONTEND_URL ?? 'http://localhost:5173';
  const allowedOrigins = (env.ALLOWED_ORIGINS ?? frontendUrl)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const cfg: AppConfig = {
    nodeEnv,
    isProd,
    port: parseInt(env.PORT ?? '3000', 10),
    apiPrefix: env.API_PREFIX ?? 'api/v1',
    mongodbUri: env.MONGODB_URI ?? '',
    frontendUrl,
    allowedOrigins,
    google: { clientId: env.GOOGLE_CLIENT_ID || undefined },
    accessTokenTtlSec: parseInt(env.ACCESS_TOKEN_TTL_SECONDS ?? '900', 10),
    refreshTokenTtlSec: parseInt(env.REFRESH_TOKEN_TTL_SECONDS ?? String(30 * 86400), 10),
    cookieDomain: env.COOKIE_DOMAIN || undefined,
    cookieSameSite: (env.COOKIE_SAMESITE as AppConfig['cookieSameSite']) ?? 'lax',
    email: {
      provider: (env.EMAIL_PROVIDER as AppConfig['email']['provider']) ?? 'console',
      from: env.EMAIL_FROM ?? 'EldoSpaces <no-reply@localhost>',
      apiKey: env.EMAIL_API_KEY || undefined,
      logoUrl: env.EMAIL_LOGO_URL || `${frontendUrl}/assets/LOGO%20WHITE.png`,
    },
    uniflow: {
      baseUrl: (env.UNIFLOW_BASE_URL ?? 'https://smsapi.solby.io').replace(/\/+$/, ''),
      apiKey: env.UNIFLOW_API_KEY || undefined,
    },
    cloudinary: {
      cloudName: env.CLOUDINARY_CLOUD_NAME || undefined,
      apiKey: env.CLOUDINARY_API_KEY || undefined,
      apiSecret: env.CLOUDINARY_API_SECRET || undefined,
    },
    upload: {
      maxImageBytes: parseInt(env.MAX_IMAGE_BYTES ?? String(5 * 1024 * 1024), 10),
      maxDocBytes: parseInt(env.MAX_DOC_BYTES ?? String(8 * 1024 * 1024), 10),
    },
    listingRequiresApproval: env.LISTING_REQUIRES_APPROVAL === 'true',
    logLevel: env.LOG_LEVEL ?? 'log',
  };
  validateConfig(cfg);
  return cfg;
}

/** Fail fast when production configuration is unsafe or incomplete. */
export function validateConfig(cfg: AppConfig): void {
  const errors: string[] = [];
  if (!cfg.mongodbUri) errors.push('MONGODB_URI is required');
  if (!['console', 'resend', 'uniflow'].includes(cfg.email.provider)) errors.push('EMAIL_PROVIDER must be one of: console, resend, uniflow');
  if (cfg.isProd) {
    if (cfg.email.provider === 'console') errors.push('EMAIL_PROVIDER=console is not allowed in production');
    if (cfg.email.provider === 'resend' && !cfg.email.apiKey) errors.push('EMAIL_API_KEY is required for the resend provider');
    if (cfg.email.provider === 'uniflow' && !cfg.uniflow.apiKey) errors.push('UNIFLOW_API_KEY is required for the uniflow provider');
    if (!cfg.google.clientId) errors.push('GOOGLE_CLIENT_ID is required in production');
    if (cfg.allowedOrigins.some((o) => !o.startsWith('https://'))) errors.push('ALLOWED_ORIGINS must be https:// in production');
    if (!cfg.frontendUrl.startsWith('https://')) errors.push('FRONTEND_URL must be https:// in production');
    if (!cfg.cloudinary.cloudName || !cfg.cloudinary.apiKey || !cfg.cloudinary.apiSecret)
      errors.push('CLOUDINARY_* variables are required in production');
  }
  if (errors.length) throw new Error(`Invalid configuration:\n - ${errors.filter(Boolean).join('\n - ')}`);
}

export const APP_CONFIG = 'APP_CONFIG';
