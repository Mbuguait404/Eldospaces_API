import { CanActivate, ExecutionContext, ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../../config/configuration';

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF defence for cookie-authenticated browsers: state-changing requests that
 * carry cookies must come from an allowed Origin. Bearer-only API clients are exempt.
 */
@Injectable()
export class OriginGuard implements CanActivate {
  constructor(@Inject(APP_CONFIG) private cfg: AppConfig) {}

  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest();
    if (SAFE.has(req.method)) return true;
    const hasCookies = !!(req.cookies?.es_at || req.cookies?.es_rt);
    const hasBearer = !!req.headers['authorization'];
    const origin: string | undefined = req.headers['origin'] ?? safeOrigin(req.headers['referer']);
    if (origin && !this.cfg.allowedOrigins.includes(origin)) throw new ForbiddenException('Origin not allowed');
    if (hasCookies && !hasBearer && !origin) throw new ForbiddenException('Origin header required');
    return true;
  }
}

function safeOrigin(referer?: string): string | undefined {
  try {
    return referer ? new URL(referer).origin : undefined;
  } catch {
    return undefined;
  }
}
