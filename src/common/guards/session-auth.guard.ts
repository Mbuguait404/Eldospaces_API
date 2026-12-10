import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ALLOW_INACTIVE, IS_PUBLIC, ROLES_KEY } from '../decorators';
import { SessionsService } from '../../auth/sessions.service';
import { UserRole } from '../types/enums';

export const ACCESS_COOKIE = 'es_at';

@Injectable()
export class SessionAuthGuard implements CanActivate {
  constructor(private reflector: Reflector, private sessions: SessionsService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const targets = [ctx.getHandler(), ctx.getClass()];
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets);
    const allowInactive = this.reflector.getAllAndOverride<boolean>(ALLOW_INACTIVE, targets);
    const roles = this.reflector.getAllAndOverride<UserRole[]>(ROLES_KEY, targets);

    const header: string | undefined = req.headers['authorization'];
    const token: string | undefined = header?.startsWith('Bearer ') ? header.slice(7) : req.cookies?.[ACCESS_COOKIE];

    if (token) {
      const auth = await this.sessions.authenticateAccessToken(token);
      if (auth) {
        req.user = auth;
        req.authVia = header?.startsWith('Bearer ') ? 'bearer' : 'cookie';
      }
    }
    if (!req.user) {
      if (isPublic) return true;
      throw new UnauthorizedException('Authentication required');
    }
    if (req.user.accountStatus === 'suspended') {
      throw new ForbiddenException('Account suspended');
    }
    if (req.user.accountStatus === 'pending_verification' && !allowInactive && !isPublic) {
      throw new ForbiddenException('Account not yet active');
    }
    if (roles?.length && !roles.includes(req.user.role)) {
      throw new ForbiddenException('Insufficient permissions');
    }
    return true;
  }
}
