import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types } from 'mongoose';

@Schema({ collection: 'sessions', timestamps: true })
export class Session {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true }) userId!: Types.ObjectId;
  @Prop({ required: true, unique: true }) accessHash!: string;
  @Prop({ required: true, unique: true }) refreshHash!: string;
  /** Previous refresh hash, kept to detect reuse of a rotated token. */
  @Prop() prevRefreshHash?: string;
  @Prop({ required: true }) accessExpiresAt!: Date;
  @Prop({ required: true }) refreshExpiresAt!: Date;
  @Prop() revokedAt?: Date;
  @Prop() userAgent?: string;
}
export const SessionSchema = SchemaFactory.createForClass(Session);
SessionSchema.index({ refreshExpiresAt: 1 }, { expireAfterSeconds: 86400 });
