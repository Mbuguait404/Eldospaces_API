import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { OAuth2Client } from 'google-auth-library';
import { APP_CONFIG, AppConfig } from '../config/configuration';

export interface GoogleIdentity { sub: string; email: string; emailVerified: boolean; name?: string; picture?: string; }

/** Verifies Google ID tokens (signature, issuer, audience, expiry) server-side. */
@Injectable()
export class GoogleVerifier {
  private client = new OAuth2Client();
  constructor(@Inject(APP_CONFIG) private cfg: AppConfig) {}

  async verify(idToken: string): Promise<GoogleIdentity> {
    if (!this.cfg.google.clientId) throw new UnauthorizedException('Google sign-in is not configured');
    try {
      const ticket = await this.client.verifyIdToken({ idToken, audience: this.cfg.google.clientId });
      const p = ticket.getPayload();
      if (!p?.sub || !p.email) throw new Error('missing claims');
      if (p.iss !== 'accounts.google.com' && p.iss !== 'https://accounts.google.com') throw new Error('bad issuer');
      return { sub: p.sub, email: p.email.toLowerCase(), emailVerified: p.email_verified === true, name: p.name, picture: p.picture };
    } catch {
      throw new UnauthorizedException('Invalid Google credential');
    }
  }
}
