import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Schema as MSchema } from 'mongoose';

@Schema({ collection: 'audit_logs', timestamps: { createdAt: true, updatedAt: false } })
export class AuditLog {
  @Prop() actorId?: string;
  @Prop() actorRole?: string;
  @Prop({ required: true, index: true }) action!: string;
  @Prop({ required: true }) entityType!: string;
  @Prop() entityId?: string;
  @Prop({ type: MSchema.Types.Mixed }) metadata?: Record<string, unknown>;
  @Prop() requestId?: string;
  createdAt!: Date;
}
export const AuditLogSchema = SchemaFactory.createForClass(AuditLog);
AuditLogSchema.index({ entityType: 1, entityId: 1, createdAt: -1 });
AuditLogSchema.index({ actorId: 1, createdAt: -1 });
// Append-only: block updates/deletes at the schema level.
for (const op of ['updateOne', 'updateMany', 'findOneAndUpdate', 'deleteOne', 'deleteMany', 'findOneAndDelete', 'replaceOne'] as const) {
  AuditLogSchema.pre(op as any, function () {
    throw new Error('Audit logs are append-only');
  });
}
