import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import * as argon2 from 'argon2';
import { User, toPublicUser } from '../users/user.schema';
import { SessionsService } from './sessions.service';
import { GoogleVerifier } from './google-verifier';
import { EmailService } from '../notifications/email.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { APP_CONFIG, AppConfig } from '../config/configuration';
import { normalizeEmail, randomToken, sha256 } from '../common/crypto.util';
import { RegisterDto } from './dto/auth.dto';

const HASH_OPTS: argon2.HashOptions = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 };
const VERIFY_TTL_MS = 24 * 3600 * 1000;
const RESET_TTL_MS = 60 * 60 * 1000;

@Injectable()
export class AuthService {
  private dummyHash?: Promise<string>;

  constructor(
    @InjectModel(User.name) private users: Model<User>,
    private sessions: SessionsService,
    private google: GoogleVerifier,
    private email: EmailService,
    private audit: AuditLogsService,
    @Inject(APP_CONFIG) private cfg: AppConfig,
  ) {}

  async register(dto: RegisterDto) {
    const email = normalizeEmail(dto.email);
    const existing = await this.users.findOne({ email }).lean();
    if (existing) {
      // Generic response (no enumeration). Tell the real owner by email instead.
      await this.email.send({ to: email, subject: 'EldoSpaces sign-up attempt', text: 'Someone tried to register with this email. If this was you, sign in or reset your password.' });
      return { message: 'If the email can be registered, a verification message has been sent.' };
    }
    const token = randomToken();
    try {
      await this.users.create({
        name: dto.name, email, phone: dto.phone, requestedAccountType: dto.accountType,
        passwordHash: await argon2.hash(dto.password, HASH_OPTS),
        role: 'seeker', accountStatus: 'pending_verification',
        emailVerifyTokenHash: sha256(token), emailVerifyExpiresAt: new Date(Date.now() + VERIFY_TTL_MS),
      });
    } catch (e: any) {
      if (e?.code !== 11000) throw e; // concurrent duplicate: stay generic
    }
    await this.email.send({ to: email, subject: 'Verify your EldoSpaces email', text: `Verify your email: ${this.cfg.frontendUrl}/verify-email?token=${token}\nThis link expires in 24 hours.` });
    return { message: 'If the email can be registered, a verification message has been sent.' };
  }

  async verifyEmail(token: string) {
    const u = await this.users.findOne({ emailVerifyTokenHash: sha256(token), emailVerifyExpiresAt: { $gt: new Date() } });
    if (!u) throw new BadRequestException('Invalid or expired verification token');
    u.emailVerifiedAt = new Date();
    if (u.accountStatus === 'pending_verification') u.accountStatus = 'active';
    u.set({ emailVerifyTokenHash: undefined, emailVerifyExpiresAt: undefined });
    await u.save();
    return { message: 'Email verified. You can now sign in.' };
  }

  async resendVerification(emailRaw: string) {
    const u = await this.users.findOne({ email: normalizeEmail(emailRaw) });
    if (u && !u.emailVerifiedAt) {
      const token = randomToken();
      u.set({ emailVerifyTokenHash: sha256(token), emailVerifyExpiresAt: new Date(Date.now() + VERIFY_TTL_MS) });
      await u.save();
      await this.email.send({ to: u.email, subject: 'Verify your EldoSpaces email', text: `Verify your email: ${this.cfg.frontendUrl}/verify-email?token=${token}` });
    }
    return { message: 'If the account exists and is unverified, a new message has been sent.' };
  }

  private async dummyVerify(password: string) {
    this.dummyHash ??= argon2.hash('dummy-password-for-timing', HASH_OPTS);
    await argon2.verify(await this.dummyHash, password).catch(() => false);
  }

  async login(emailRaw: string, password: string, userAgent?: string) {
    const u = await this.users.findOne({ email: normalizeEmail(emailRaw) }).select('+passwordHash');
    if (!u || !u.passwordHash) {
      await this.dummyVerify(password);
      throw new UnauthorizedException('Invalid email or password');
    }
    if (!(await argon2.verify(u.passwordHash, password).catch(() => false))) throw new UnauthorizedException('Invalid email or password');
    if (u.accountStatus === 'suspended') throw new ForbiddenException('Account suspended');
    if (!u.emailVerifiedAt) throw new ForbiddenException({ code: 'EMAIL_NOT_VERIFIED', message: 'Please verify your email before signing in' });
    u.lastLoginAt = new Date();
    await u.save();
    const tokens = await this.sessions.create(String(u._id), userAgent);
    return { user: toPublicUser(u), tokens };
  }

  async forgotPassword(emailRaw: string) {
    const u = await this.users.findOne({ email: normalizeEmail(emailRaw) });
    if (u && u.accountStatus !== 'suspended') {
      const token = randomToken();
      u.set({ resetTokenHash: sha256(token), resetTokenExpiresAt: new Date(Date.now() + RESET_TTL_MS) });
      await u.save();
      await this.email.send({ to: u.email, subject: 'Reset your EldoSpaces password', text: `Reset your password: ${this.cfg.frontendUrl}/reset-password?token=${token}\nThis link expires in 1 hour. Ignore this message if you did not ask for it.` });
    }
    return { message: 'If an account exists for that email, a reset message has been sent.' };
  }

  async resetPassword(token: string, password: string) {
    const u = await this.users.findOne({ resetTokenHash: sha256(token), resetTokenExpiresAt: { $gt: new Date() } });
    if (!u) throw new BadRequestException('Invalid or expired reset token');
    u.passwordHash = await argon2.hash(password, HASH_OPTS);
    u.set({ resetTokenHash: undefined, resetTokenExpiresAt: undefined });
    if (!u.emailVerifiedAt) { u.emailVerifiedAt = new Date(); if (u.accountStatus === 'pending_verification') u.accountStatus = 'active'; }
    await u.save();
    await this.sessions.revokeAllForUser(String(u._id));
    await this.audit.record({ id: String(u._id), role: u.role }, 'auth.password_reset', 'user', String(u._id));
    return { message: 'Password updated. Please sign in.' };
  }

  async changePassword(userId: string, sessionId: string, currentPassword: string | undefined, newPassword: string) {
    const u = await this.users.findById(userId).select('+passwordHash');
    if (!u) throw new NotFoundException('User not found');
    if (u.passwordHash) {
      if (!currentPassword || !(await argon2.verify(u.passwordHash, currentPassword).catch(() => false)))
        throw new UnauthorizedException('Current password is incorrect');
    }
    u.passwordHash = await argon2.hash(newPassword, HASH_OPTS);
    await u.save();
    await this.sessions.revokeAllForUser(userId, sessionId);
    await this.audit.record({ id: userId, role: u.role }, 'auth.password_change', 'user', userId);
    return { message: 'Password changed.' };
  }

  async googleSignIn(idToken: string, userAgent?: string) {
    const g = await this.google.verify(idToken);
    if (!g.emailVerified) throw new UnauthorizedException('Google email is not verified');
    let u = await this.users.findOne({ googleSubject: g.sub });
    if (!u) {
      const byEmail = await this.users.findOne({ email: g.email });
      if (byEmail?.emailVerifiedAt) {
        if (byEmail.accountStatus === 'suspended') throw new ForbiddenException('Account suspended');
        byEmail.googleSubject = g.sub;
        byEmail.profilePhotoUrl ??= g.picture;
        try {
          await byEmail.save();
        } catch (e: any) {
          if (e?.code === 11000) throw new ConflictException({ code: 'ACCOUNT_LINK_REQUIRED', message: 'This Google account is already linked to another user.' });
          throw e;
        }
        await this.audit.record({ id: String(byEmail._id), role: byEmail.role }, 'auth.google_auto_link', 'user', String(byEmail._id));
        u = byEmail;
      }
      if (byEmail) {
        // Unverified password account: nobody has proven they own this email. Google just did, so the
        // genuine owner takes the account over. Dropping the password/tokens/sessions defeats
        // "pre-hijacking" (an attacker registering a victim's email first to lock them out or keep access).
        byEmail.set({
          googleSubject: g.sub, emailVerifiedAt: new Date(), profilePhotoUrl: byEmail.profilePhotoUrl ?? g.picture,
          passwordHash: undefined, emailVerifyTokenHash: undefined, emailVerifyExpiresAt: undefined,
          resetTokenHash: undefined, resetTokenExpiresAt: undefined,
        });
        if (byEmail.accountStatus === 'pending_verification') byEmail.accountStatus = 'active';
        try {
          await byEmail.save();
        } catch (e: any) {
          if (e?.code === 11000) throw new ConflictException({ code: 'ACCOUNT_LINK_REQUIRED', message: 'This Google account is already linked to another user.' });
          throw e;
        }
        await this.sessions.revokeAllForUser(String(byEmail._id));
        await this.audit.record({ id: String(byEmail._id), role: byEmail.role }, 'auth.google_claim_unverified', 'user', String(byEmail._id));
        u = byEmail;
      }
      if (!u) try {
        u = await this.users.create({ name: g.name ?? g.email.split('@')[0], email: g.email, googleSubject: g.sub, emailVerifiedAt: new Date(), profilePhotoUrl: g.picture, role: 'seeker', accountStatus: 'active' });
      } catch (e: any) {
        if (e?.code !== 11000) throw e;
        u = await this.users.findOne({ googleSubject: g.sub });
        if (!u) throw new ConflictException({ code: 'ACCOUNT_LINK_REQUIRED', message: 'An account with this email already exists.' });
      }
    }
    if (u.accountStatus === 'suspended') throw new ForbiddenException('Account suspended');
    u.lastLoginAt = new Date();
    await u.save();
    return { user: toPublicUser(u), tokens: await this.sessions.create(String(u._id), userAgent) };
  }

  async linkGoogle(userId: string, idToken: string) {
    const g = await this.google.verify(idToken);
    if (!g.emailVerified) throw new UnauthorizedException('Google email is not verified');
    const u = await this.users.findById(userId);
    if (!u) throw new NotFoundException('User not found');
    if (u.googleSubject) throw new ConflictException('A Google account is already linked');
    if (g.email !== u.email) throw new BadRequestException('The Google account email must match your account email');
    if (await this.users.exists({ googleSubject: g.sub })) throw new ConflictException('This Google account is linked to another user');
    u.googleSubject = g.sub;
    await u.save();
    await this.audit.record({ id: userId, role: u.role }, 'auth.google_link', 'user', userId);
    return { message: 'Google account linked.' };
  }
}
