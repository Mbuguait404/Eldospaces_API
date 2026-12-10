import { Inject, Injectable, Logger } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../../config/configuration';

export type UniflowChannel = 'email' | 'sms' | 'whatsapp' | 'push' | 'system';

export interface UniflowNotification {
  type: UniflowChannel;
  to: string;
  message: string;
  subject?: string;
  attachments?: unknown[];
}

export interface UniflowEmailInput {
  to: string;
  subject: string;
  message: string;
  attachments?: unknown[];
}

const REQUEST_TIMEOUT_MS = 15_000;

@Injectable()
export class UniflowService {
  private readonly logger = new Logger('Uniflow');

  constructor(@Inject(APP_CONFIG) private readonly cfg: AppConfig) {}

  get configured(): boolean {
    return Boolean(this.cfg.uniflow.apiKey);
  }

  async sendEmail(input: UniflowEmailInput): Promise<void> {
    await this.send({
      type: 'email',
      to: input.to,
      subject: input.subject,
      message: input.message,
      attachments: input.attachments,
    });
  }

  async sendSms(to: string, message: string): Promise<void> {
    await this.send({ type: 'sms', to, message, attachments: [] });
  }

  async send(notification: UniflowNotification): Promise<void> {
    await this.request('POST', '/notifications/send', {
      ...notification,
      attachments: notification.attachments ?? [],
    });
  }

  getTemplates(): Promise<unknown> {
    return this.request('GET', '/templates');
  }

  getLogs(params: Record<string, string | number> = {}): Promise<unknown> {
    const query = new URLSearchParams(
      Object.entries(params).map(([key, value]) => [key, String(value)]),
    ).toString();
    return this.request('GET', `/message-logs${query ? `?${query}` : ''}`);
  }

  getOrganization(): Promise<unknown> {
    return this.request('GET', '/organizations/current');
  }

  private async request(method: 'GET' | 'POST', path: string, body?: unknown): Promise<any> {
    const apiKey = this.cfg.uniflow.apiKey;
    if (!apiKey) throw new Error('Uniflow is not configured: UNIFLOW_API_KEY is missing');

    let res: Response;
    try {
      res = await fetch(`${this.cfg.uniflow.baseUrl}${path}`, {
        method,
        headers: {
          'UNIFIED-API-Key': apiKey,
          'Content-Type': 'application/json',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'request failed';
      this.logger.error(`Uniflow ${method} ${path} failed: ${reason}`);
      throw new Error(`Uniflow request failed: ${reason}`);
    }

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      this.logger.error(`Uniflow ${method} ${path} responded ${res.status}${detail ? `: ${detail.slice(0, 300)}` : ''}`);
      throw new Error(`Uniflow responded with HTTP ${res.status}`);
    }

    if (res.status === 204) return undefined;
    return res.json().catch(() => undefined);
  }
}
