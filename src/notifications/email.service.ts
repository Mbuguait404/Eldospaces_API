import { Inject, Injectable, Logger } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../config/configuration';
import { UniflowService } from '../integrations/uniflow/uniflow.service';

export interface OutgoingEmail {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

@Injectable()
export class EmailService {
  private logger = new Logger('Email');
  readonly outbox: OutgoingEmail[] = [];

  constructor(
    @Inject(APP_CONFIG) private cfg: AppConfig,
    private uniflow: UniflowService,
  ) {}

  async send(mail: OutgoingEmail): Promise<void> {
    if (this.cfg.email.provider === 'console') {
      if (this.cfg.isProd) throw new Error('Console email provider is disabled in production');
      this.outbox.push(mail);
      if (this.cfg.nodeEnv !== 'test') this.logger.log(`[DEV EMAIL] to=${mail.to} subject="${mail.subject}"\n${mail.text}`);
      return;
    }

    if (this.cfg.email.provider === 'uniflow') {
      try {
        await this.uniflow.sendEmail({
          to: mail.to,
          subject: mail.subject,
          message: mail.html ?? renderEmailHtml(mail, this.cfg.email.logoUrl),
        });
      } catch (error) {
        const reason = error instanceof Error ? error.message : 'unknown error';
        this.logger.error(`Email to ${mail.to} via Uniflow failed: ${reason}`);
        if (!this.cfg.isProd) {
          this.outbox.push(mail);
          if (this.cfg.nodeEnv !== 'test') this.logger.log(`[EMAIL FALLBACK] to=${mail.to} subject="${mail.subject}"\n${mail.text}`);
        }
      }
      return;
    }

    const payload: Record<string, unknown> = {
      from: this.cfg.email.from,
      to: [mail.to],
      subject: mail.subject,
      text: mail.text,
    };
    if (mail.html) payload.html = mail.html;

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.cfg.email.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) this.logger.error(`Email provider responded ${res.status}`);
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function linkify(escaped: string): string {
  return escaped.replace(
    /(https?:\/\/[^\s<]+)/g,
    '<a href="$1" style="color:#0d5462;text-decoration:underline">$1</a>',
  );
}

export function renderEmailHtml(mail: Pick<OutgoingEmail, 'subject' | 'text'>, logoUrl?: string): string {
  const blocks = mail.text.split(/\n{2,}/);
  const body = blocks
    .map((block) => {
      const lines = block.split('\n').map((line) => linkify(escapeHtml(line))).join('<br />');
      return `<p style="margin:0 0 16px;line-height:1.6;color:#334155;font-size:15px">${lines}</p>`;
    })
    .join('');

  const brand = logoUrl
    ? `<img src="${escapeHtml(logoUrl)}" alt="EldoSpaces" width="200" height="75" style="display:block;border:0;outline:none;text-decoration:none;height:auto;max-width:200px" />`
    : '<span style="color:#ffffff;font-size:20px;font-weight:700;letter-spacing:0.5px">EldoSpaces</span>';

  return `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:0;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:32px 16px">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden">
            <tr>
              <td style="background:#063A44;padding:22px 28px">${brand}</td>
            </tr>
            <tr>
              <td style="padding:28px">${body}</td>
            </tr>
            <tr>
              <td style="padding:16px 28px;background:#f8fafc;color:#94a3b8;font-size:12px">EldoSpaces &middot; Eldoret, Kenya</td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}
