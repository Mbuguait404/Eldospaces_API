import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import { LEAD_CHANNELS, LEAD_OUTCOMES, LEAD_STATUSES, LeadChannel, LeadOutcome, LeadStatus } from '../common/types/enums';

@Schema({ timestamps: true, collection: 'leads' })
export class Lead {
  @Prop({ type: Types.ObjectId, ref: 'Listing', required: true, index: true }) listingId!: Types.ObjectId;
  @Prop({ required: true }) listingTitle!: string;
  /** Derived from the listing at creation; immutable. */
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true }) listerId!: Types.ObjectId;
  @Prop({ type: Types.ObjectId, ref: 'User' }) seekerId?: Types.ObjectId;
  @Prop({ type: Types.ObjectId, ref: 'Conversation', index: true }) conversationId?: Types.ObjectId;
  @Prop({ required: true, trim: true, maxlength: 120 }) seekerName!: string;
  @Prop({ trim: true, lowercase: true, maxlength: 254 }) seekerEmail?: string;
  @Prop({ trim: true, maxlength: 30 }) seekerPhone?: string;
  @Prop({ enum: LEAD_CHANNELS, default: 'phone' }) contactChannel!: LeadChannel;
  @Prop({ maxlength: 1000 }) message?: string;
  @Prop({ enum: LEAD_STATUSES, default: 'new_enquiry' }) status!: LeadStatus;
  @Prop({ enum: LEAD_OUTCOMES }) outcome?: LeadOutcome;
  @Prop() viewingAt?: Date;
  @Prop() firstResponseAt?: Date;
  @Prop() lastActivityAt?: Date;
  @Prop({ maxlength: 2000 }) notes?: string;
  createdAt!: Date;
  updatedAt!: Date;
}
export const LeadSchema = SchemaFactory.createForClass(Lead);
LeadSchema.index({ listerId: 1, status: 1, createdAt: -1 });
LeadSchema.index({ seekerId: 1, createdAt: -1 });
