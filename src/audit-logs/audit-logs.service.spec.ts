import { AuditLogsService } from './audit-logs.service';

describe('AuditLogsService', () => {
  it('strips secrets and document references from metadata', async () => {
    const create = jest.fn();
    const svc = new AuditLogsService({ create } as any);
    await svc.record({ id: 'a', role: 'admin' }, 'x.y', 'thing', '1', { reason: 'ok', password: 'p', resetToken: 't', documentUrl: 'd', passwordHash: 'h' }, 'req-1');
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ actorId: 'a', actorRole: 'admin', action: 'x.y', requestId: 'req-1', metadata: { reason: 'ok' } }));
  });
});
