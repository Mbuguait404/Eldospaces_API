import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { User, toPublicUser } from './user.schema';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { SessionsService } from '../auth/sessions.service';
import { AuthUser } from '../common/decorators';
import { assertObjectId, escapeRegex, pageMeta } from '../common/dto';
import { UserRole } from '../common/types/enums';

@Injectable()
export class UsersService {
  constructor(
    @InjectModel(User.name) private model: Model<User>,
    private audit: AuditLogsService,
    private sessions: SessionsService,
  ) {}

  async getPublic(id: string) {
    const u = await this.model.findById(id).select('+passwordHash').lean();
    if (!u) throw new NotFoundException('User not found');
    const pub = toPublicUser(u);
    return { ...pub, hasPassword: !!u.passwordHash, googleLinked: !!u.googleSubject };
  }

  async updateProfile(id: string, dto: { name?: string; phone?: string; profilePhotoUrl?: string; requestedAccountType?: string }) {
    const set: Record<string, unknown> = {};
    for (const k of ['name', 'phone', 'profilePhotoUrl', 'requestedAccountType'] as const) if (dto[k] !== undefined) set[k] = dto[k];
    await this.model.updateOne({ _id: id }, { $set: set });
    return this.getPublic(id);
  }

  async adminList(q: { page: number; limit: number; search?: string; role?: string; status?: string }) {
    const filter: Record<string, unknown> = {};
    if (q.search) {
      const re = new RegExp(escapeRegex(q.search), 'i');
      filter.$or = [{ name: re }, { email: re }];
    }
    if (q.role) filter.role = q.role;
    if (q.status) filter.accountStatus = q.status;
    const [items, total] = await Promise.all([
      this.model.find(filter).sort({ createdAt: -1 }).skip((q.page - 1) * q.limit).limit(q.limit).lean(),
      this.model.countDocuments(filter),
    ]);
    return { items: items.map(toPublicUser), meta: pageMeta(total, q.page, q.limit) };
  }

  async adminGet(id: string) {
    assertObjectId(id);
    return this.getPublic(id);
  }

  async setStatus(actor: AuthUser, id: string, status: 'active' | 'suspended', reason: string | undefined, requestId?: string) {
    assertObjectId(id);
    const target = await this.model.findById(id);
    if (!target) throw new NotFoundException('User not found');
    if (String(target._id) === actor.id) throw new BadRequestException('You cannot change your own status');
    if (['admin', 'superadmin'].includes(target.role) && actor.role !== 'superadmin')
      throw new ConflictException('Only a superadmin can change an admin account');
    // Reactivating someone who never verified their email must not skip verification.
    target.accountStatus = status === 'active' && !target.emailVerifiedAt ? 'pending_verification' : status;
    await target.save();
    if (status === 'suspended') await this.sessions.revokeAllForUser(id);
    await this.audit.record(actor, status === 'suspended' ? 'user.suspend' : 'user.reactivate', 'user', id, { reason }, requestId);
    return toPublicUser(target);
  }

  /** Role changes: admins may grant owner/agent/seeker; only superadmin touches admin roles. */
  async setRole(actor: AuthUser, id: string, role: UserRole, requestId?: string) {
    assertObjectId(id);
    const target = await this.model.findById(id);
    if (!target) throw new NotFoundException('User not found');
    if (String(target._id) === actor.id) throw new BadRequestException('You cannot change your own role');
    const privileged = (r: string) => r === 'admin' || r === 'superadmin';
    if ((privileged(role) || privileged(target.role)) && actor.role !== 'superadmin')
      throw new ConflictException('Only a superadmin can grant or revoke privileged roles');
    const before = target.role;
    target.role = role;
    await target.save();
    await this.sessions.revokeAllForUser(id); // force re-auth with new privileges
    await this.audit.record(actor, 'user.role_change', 'user', id, { from: before, to: role }, requestId);
    return toPublicUser(target);
  }

  /**
   * Controlled self-service transition seeker -> owner/agent. Requires a verified email.
   * Grants listing rights only; it never grants a verification badge or any admin power.
   */
  async activateLister(actor: AuthUser, accountType: 'owner' | 'agent', requestId?: string) {
    if (!['seeker', 'owner', 'agent'].includes(actor.role)) throw new ConflictException('Administrators cannot change account type here');
    const u = await this.model.findById(actor.id);
    if (!u) throw new NotFoundException('User not found');
    if (!u.emailVerifiedAt) throw new ConflictException('Verify your email before activating a lister account');
    const before = u.role;
    u.role = accountType;
    u.requestedAccountType = accountType;
    await u.save();
    await this.audit.record(actor, 'user.activate_lister', 'user', actor.id, { from: before, to: accountType }, requestId);
    return toPublicUser(u);
  }

  async setVerified(id: string, verified: boolean) {
    await this.model.updateOne({ _id: id }, { isVerified: verified });
  }
}
