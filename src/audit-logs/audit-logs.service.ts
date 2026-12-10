import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { AuditLog } from './audit-log.schema';
import { AuthUser } from '../common/decorators';
import { escapeRegex, pageMeta } from '../common/dto';

const REDACT = /pass|token|secret|hash|document/i;
function scrub(meta?: Record<string, unknown>) {
  if (!meta) return meta;
  return Object.fromEntries(Object.entries(meta).filter(([k]) => !REDACT.test(k)));
}

@Injectable()
export class AuditLogsService {
  constructor(@InjectModel(AuditLog.name) private model: Model<AuditLog>) {}

  async record(
    actor: Pick<AuthUser, 'id' | 'role'> | null,
    action: string,
    entityType: string,
    entityId?: string,
    metadata?: Record<string, unknown>,
    requestId?: string,
  ) {
    await this.model.create({ actorId: actor?.id, actorRole: actor?.role, action, entityType, entityId, metadata: scrub(metadata), requestId });
  }

  async list(q: { page: number; limit: number; action?: string; entityType?: string; actorId?: string }) {
    const filter: Record<string, unknown> = {};
    if (q.action) filter.action = new RegExp('^' + escapeRegex(q.action));
    if (q.entityType) filter.entityType = q.entityType;
    if (q.actorId) filter.actorId = q.actorId;
    const [items, total] = await Promise.all([
      this.model.find(filter).sort({ createdAt: -1 }).skip((q.page - 1) * q.limit).limit(q.limit).lean(),
      this.model.countDocuments(filter),
    ]);
    return { items, meta: pageMeta(total, q.page, q.limit) };
  }
}
