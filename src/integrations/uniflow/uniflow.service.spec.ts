import { loadConfig } from '../../config/configuration';
import { UniflowService } from './uniflow.service';

function config(overrides: NodeJS.ProcessEnv = {}) {
  return loadConfig({
    NODE_ENV: 'test',
    MONGODB_URI: 'mongodb://x',
    UNIFLOW_API_KEY: 'test-key',
    UNIFLOW_BASE_URL: 'https://uniflow.test/',
    ...overrides,
  });
}

describe('UniflowService', () => {
  const fetchMock = jest.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    (globalThis as any).fetch = fetchMock;
  });

  it('sends an email notification through the gateway', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({ queued: true }) });

    const service = new UniflowService(config());
    await service.sendEmail({ to: 'jane@example.com', subject: 'Welcome', message: '<p>Hi Jane</p>' });

    expect(fetchMock).toHaveBeenCalledWith(
      'https://uniflow.test/notifications/send',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ 'UNIFIED-API-Key': 'test-key' }),
        body: JSON.stringify({
          type: 'email',
          to: 'jane@example.com',
          subject: 'Welcome',
          message: '<p>Hi Jane</p>',
          attachments: [],
        }),
      }),
    );
  });

  it('throws without an api key', async () => {
    const service = new UniflowService(config({ UNIFLOW_API_KEY: '' }));
    await expect(service.sendSms('+254700000000', 'hello')).rejects.toThrow(/UNIFLOW_API_KEY/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('throws when the gateway rejects the request', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 402, text: async () => 'insufficient credits' });

    const service = new UniflowService(config());
    await expect(service.sendSms('+254700000000', 'hello')).rejects.toThrow(/HTTP 402/);
  });

  it('builds message-log query parameters', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => [] });

    const service = new UniflowService(config());
    await service.getLogs({ page: 2, limit: 10 });

    expect(fetchMock).toHaveBeenCalledWith(
      'https://uniflow.test/message-logs?page=2&limit=10',
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('reports configuration status without calling the network', () => {
    expect(new UniflowService(config()).configured).toBe(true);
    expect(new UniflowService(config({ UNIFLOW_API_KEY: '' })).configured).toBe(false);
  });
});
