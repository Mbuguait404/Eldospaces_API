import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Session } from './session.schema';
import { User } from '../users/user.schema';
import { APP_CONFIG, AppConfig } from '../config/configuration';
import { randomToken, sha256 } from '../common/crypto.util';
import { AuthUser } from '../common/decorators';

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
  accessExpiresAt: Date;
  refreshExpiresAt: Date;
}

@Injectable()
export class SessionsService {
  constructor(
    @InjectModel(Session.name) private sessions: Model<Session>,
    @InjectModel(User.name) private users: Model<User>,
    @Inject(APP_CONFIG) private cfg: AppConfig,
  ) {}

  async create(userId: string, userAgent?: string): Promise<IssuedTokens> {
    const t = this.mint();
    await this.sessions.create({
      userId: new Types.ObjectId(userId),
      accessHash: sha256(t.accessToken),
      refreshHash: sha256(t.refreshToken),
      accessExpiresAt: t.accessExpiresAt,
      refreshExpiresAt: t.refreshExpiresAt,
      userAgent: userAgent?.slice(0, 200),
    });
    return t;
  }

  private mint(): IssuedTokens {
    const now = Date.now();
    return {
      accessToken: randomToken(),
      refreshToken: randomToken(),
      accessExpiresAt: new Date(now + this.cfg.accessTokenTtlSec * 1000),
      refreshExpiresAt: new Date(now + this.cfg.refreshTokenTtlSec * 1000),
    };
  }

  async authenticateAccessToken(token: string): Promise<AuthUser | null> {
    const s = await this.sessions.findOne({ accessHash: sha256(token), revokedAt: { $exists: false }, accessExpiresAt: { $gt: new Date() } }).lean();
    if (!s) return null;
    const u = await this.users.findById(s.userId).lean();
    if (!u) return null;
    return { id: String(u._id), email: u.email, name: u.name, role: u.role, accountStatus: u.accountStatus, sessionId: String(s._id) };
  }

  /** Rotates the refresh token. Reuse of an already-rotated token revokes the session. */
  async refresh(refreshToken: string): Promise<{ tokens: IssuedTokens; userId: string }> {
    const h = sha256(refreshToken);
    const reused = await this.sessions.findOne({ prevRefreshHash: h });
    if (reused) {
      await this.sessions.updateOne({ _id: reused._id }, { revokedAt: new Date() });
      throw new UnauthorizedException('Session revoked');
    }
    const s = await this.sessions.findOne({ refreshHash: h, revokedAt: { $exists: false }, refreshExpiresAt: { $gt: new Date() } });
    if (!s) throw new UnauthorizedException('Invalid session');
    const u = await this.users.findById(s.userId).lean();
    if (!u || u.accountStatus === 'suspended') {
      await this.sessions.updateOne({ _id: s._id }, { revokedAt: new Date() });
      throw new UnauthorizedException('Invalid session');
    }
    const t = this.mint();
    // Atomic rotate: only succeeds if the refresh hash is still the current one.
    const upd = await this.sessions.updateOne(
      { _id: s._id, refreshHash: h, revokedAt: { $exists: false } },
      { accessHash: sha256(t.accessToken), refreshHash: sha256(t.refreshToken), prevRefreshHash: h, accessExpiresAt: t.accessExpiresAt, refreshExpiresAt: t.refreshExpiresAt },
    );
    if (!upd.modifiedCount) throw new UnauthorizedException('Invalid session');
    return { tokens: t, userId: String(s.userId) };
  }

  async revoke(sessionId: string) {
    await this.sessions.updateOne({ _id: sessionId }, { revokedAt: new Date() });
  }
  async revokeByRefreshToken(refreshToken: string) {
    await this.sessions.updateOne({ refreshHash: sha256(refreshToken) }, { revokedAt: new Date() });
  }
  async revokeAllForUser(userId: string, exceptSessionId?: string) {
    const filter: Record<string, unknown> = { userId: new Types.ObjectId(userId), revokedAt: { $exists: false } };
    if (exceptSessionId) filter._id = { $ne: new Types.ObjectId(exceptSessionId) };
    await this.sessions.updateMany(filter, { revokedAt: new Date() });
  }
}
