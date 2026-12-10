import { Body, Controller, Get, HttpCode, Param, Patch, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsMongoId, IsOptional, IsString, MaxLength } from 'class-validator';
import { UsersService } from '../users/users.service';
import { ListingsService } from '../listings/listings.service';
import { BookingsService } from '../bookings/bookings.service';
import { VerificationsService } from '../verifications/verifications.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { AuthUser, CurrentUser, Roles } from '../common/decorators';
import { PaginationDto } from '../common/dto';
import { USER_ROLES, UserRole } from '../common/types/enums';

export class AdminUsersQuery extends PaginationDto {
  @IsOptional() @IsString() @MaxLength(100) search?: string;
  @IsOptional() @IsIn(USER_ROLES as unknown as string[]) role?: string;
  @IsOptional() @IsIn(['active', 'suspended', 'pending_verification']) status?: string;
}
export class SetStatusDto { @IsIn(['active', 'suspended']) status!: 'active' | 'suspended'; @IsOptional() @IsString() @MaxLength(500) reason?: string; }
export class SetRoleDto { @IsIn(USER_ROLES as unknown as string[]) role!: UserRole; }
export class AdminListingsQuery extends PaginationDto {
  @IsOptional() @IsString() @MaxLength(100) search?: string;
  @IsOptional() @IsIn(['available', 'unavailable', 'rented', 'sold', 'draft']) status?: string;
  @IsOptional() @IsIn(['pending', 'approved', 'rejected', 'suspended']) moderationStatus?: string;
}
export class ModerateDto { @IsIn(['approved', 'rejected', 'suspended']) moderationStatus!: 'approved' | 'rejected' | 'suspended'; @IsOptional() @IsString() @MaxLength(500) reason?: string; }
export class FeatureDto { @IsBoolean() featured!: boolean; }
export class ReportsQuery extends PaginationDto { @IsOptional() @IsIn(['open', 'resolved', 'dismissed']) status?: string; }
export class ResolveReportDto { @IsIn(['resolved', 'dismissed']) status!: 'resolved' | 'dismissed'; }
export class BookingsAdminQuery extends PaginationDto { @IsOptional() @IsIn(['requested', 'accepted', 'declined', 'cancelled', 'completed']) status?: string; }
export class AuditQuery extends PaginationDto {
  @IsOptional() @IsString() @MaxLength(60) action?: string;
  @IsOptional() @IsString() @MaxLength(40) entityType?: string;
  @IsOptional() @IsMongoId() actorId?: string;
}

@ApiTags('admin')
@Roles('admin', 'superadmin')
@Controller('admin')
export class AdminController {
  constructor(
    private users: UsersService, private listings: ListingsService, private bookings: BookingsService,
    private verifications: VerificationsService, private audit: AuditLogsService,
  ) {}

  @Get('stats') async stats() {
    const [listings, bookings, verifications] = await Promise.all([this.listings.counts(), this.bookings.counts(), this.verifications.counts()]);
    return { listings, bookings, verifications };
  }

  @Get('users') users_(@Query() q: AdminUsersQuery) { return this.users.adminList({ page: q.page ?? 1, limit: q.limit ?? 20, search: q.search, role: q.role, status: q.status }); }
  @Get('users/:id') user(@Param('id') id: string) { return this.users.adminGet(id); }
  @Patch('users/:id/status') setStatus(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: SetStatusDto, @Req() req: any) { return this.users.setStatus(u, id, dto.status, dto.reason, req.id); }
  /** Granting/revoking admin or superadmin is enforced as superadmin-only inside the service. */
  @Patch('users/:id/role') setRole(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: SetRoleDto, @Req() req: any) { return this.users.setRole(u, id, dto.role, req.id); }

  @Get('listings') listings_(@Query() q: AdminListingsQuery) { return this.listings.adminList({ page: q.page ?? 1, limit: q.limit ?? 20, search: q.search, status: q.status, moderationStatus: q.moderationStatus }); }
  @Patch('listings/:id/moderation') moderate(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: ModerateDto, @Req() req: any) { return this.listings.moderate(u, id, dto.moderationStatus, dto.reason, req.id); }
  @Patch('listings/:id/featured') feature(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: FeatureDto, @Req() req: any) { return this.listings.setFeatured(u, id, dto.featured, req.id); }

  @Get('reports') reports(@Query() q: ReportsQuery) { return this.listings.adminReports({ page: q.page ?? 1, limit: q.limit ?? 20, status: q.status }); }
  @Patch('reports/:id') resolve(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: ResolveReportDto, @Req() req: any) { return this.listings.resolveReport(u, id, dto.status, req.id); }

  @Get('bookings') bookings_(@Query() q: BookingsAdminQuery) { return this.bookings.adminList({ page: q.page ?? 1, limit: q.limit ?? 20, status: q.status }); }
  @Get('audit-logs') auditLogs(@Query() q: AuditQuery) { return this.audit.list({ page: q.page ?? 1, limit: q.limit ?? 50, action: q.action, entityType: q.entityType, actorId: q.actorId }); }
}
