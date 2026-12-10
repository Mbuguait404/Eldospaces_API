import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import { UserRole } from '../types/enums';

export const IS_PUBLIC = 'isPublic';
/** Route does not require authentication; a valid session is still attached if present. */
export const Public = () => SetMetadata(IS_PUBLIC, true);
export const ROLES_KEY = 'roles';
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);
/** Allows suspended/pending accounts (e.g. /auth/me, logout). */
export const ALLOW_INACTIVE = 'allowInactive';
export const AllowInactive = () => SetMetadata(ALLOW_INACTIVE, true);

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  accountStatus: string;
  sessionId: string;
}

export const CurrentUser = createParamDecorator((_d: unknown, ctx: ExecutionContext): AuthUser | undefined => {
  return ctx.switchToHttp().getRequest().user;
});
