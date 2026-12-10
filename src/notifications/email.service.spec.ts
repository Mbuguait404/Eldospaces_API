import { loadConfig } from '../config/configuration';
import { EmailService, renderEmailHtml } from './email.service';

function config(overrides: NodeJS.ProcessEnv = {}) {
  return loadConfig({ NODE_ENV: 'test', MONGODB_URI: 'mongodb://x', ...overrides });
}

function uniflowMock() {
  return { sendEmail: jest.fn().mockResolvedValue(undefined) };
}

describe('EmailService', () => {
  it('keeps the console provider outbox behaviour in development and tests', async () => {
    const service = new EmailService(config(), uniflowMock() as any);
    await service.send({ to: 'a@example.com', subject: 'Hi', text: 'Hello' });

    expect(service.outbox).toHaveLength(1);
    expect(service.outbox[0]).toEqual({ to: 'a@example.com', subject: 'Hi', text: 'Hello' });
  });

  it('sends through Uniflow with rendered html when the provider is uniflow', async () => {
    const uniflow = uniflowMock();
    const service = new EmailService(config({ EMAIL_PROVIDER: 'uniflow', UNIFLOW_API_KEY: 'k' }), uniflow as any);

    await service.send({
      to: 'a@example.com',
      subject: 'Verify your EldoSpaces email',
      text: 'Verify your email: https://eldospaces.test/verify-email?token=abc\nThis link expires in 24 hours.',
    });

    expect(uniflow.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'a@example.com',
        subject: 'Verify your EldoSpaces email',
        message: expect.stringContaining('LOGO%20WHITE.png'),
      }),
    );
    expect(uniflow.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining('href="https://eldospaces.test/verify-email?token=abc"'),
      }),
    );
  });

  it('passes explicit html through untouched', async () => {
    const uniflow = uniflowMock();
    const service = new EmailService(config({ EMAIL_PROVIDER: 'uniflow', UNIFLOW_API_KEY: 'k' }), uniflow as any);

    await service.send({ to: 'a@example.com', subject: 'Hi', text: 'Hello', html: '<p>Custom</p>' });

    expect(uniflow.sendEmail).toHaveBeenCalledWith(expect.objectContaining({ message: '<p>Custom</p>' }));
  });

  it('does not fail the caller when Uniflow is temporarily unavailable', async () => {
    const uniflow = { sendEmail: jest.fn().mockRejectedValue(new Error('gateway down')) };
    const service = new EmailService(config({ EMAIL_PROVIDER: 'uniflow', UNIFLOW_API_KEY: 'k' }), uniflow as any);

    await expect(service.send({ to: 'a@example.com', subject: 'Hi', text: 'Hello' })).resolves.toBeUndefined();
    expect(service.outbox).toHaveLength(1);
  });
});

describe('renderEmailHtml', () => {
  it('renders the official logo when a logo url is provided', () => {
    const html = renderEmailHtml({ subject: 'x', text: 'Hello' }, 'https://eldospaces.test/assets/eldospaces-wordmark-white.png');

    expect(html).toContain('<img src="https://eldospaces.test/assets/eldospaces-wordmark-white.png" alt="EldoSpaces"');
  });

  it('falls back to a text wordmark without a logo url', () => {
    const html = renderEmailHtml({ subject: 'x', text: 'Hello' });

    expect(html).not.toContain('<img');
    expect(html).toContain('EldoSpaces</span>');
  });

  it('escapes markup and linkifies urls', () => {
    const html = renderEmailHtml({ subject: 'x', text: '<script>alert(1)</script> Visit https://eldospaces.co.ke' });

    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('<a href="https://eldospaces.co.ke"');
  });
});
