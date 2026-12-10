import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Schema as MSchema, Types } from 'mongoose';

@Schema({ timestamps: true, collection: 'saved_searches' })
export class SavedSearch {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true }) userId!: Types.ObjectId;
  @Prop({ required: true, trim: true, maxlength: 100 }) title!: string;
  @Prop({ type: MSchema.Types.Mixed, required: true }) filters!: Record<string, unknown>;
  /** Persisted preference only. Phase 1 does NOT send alert emails (see README). */
  @Prop({ default: false }) alertsEnabled!: boolean;
  createdAt!: Date;
  updatedAt!: Date;
}
export const SavedSearchSchema = SchemaFactory.createForClass(SavedSearch);
