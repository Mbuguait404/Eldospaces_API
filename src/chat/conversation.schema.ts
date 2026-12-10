import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import { CONVERSATION_STATUSES, ConversationStatus } from '../common/types/enums';

@Schema({ _id: false })
export class ListingSnapshot {
  @Prop({ required: true }) title!: string;
  @Prop() slug?: string;
  @Prop({ required: true }) price!: number;
  @Prop({ required: true }) pricePeriod!: string;
  @Prop({ required: true }) transactionType!: string;
  @Prop() category?: string;
  @Prop() estate?: string;
  @Prop() town?: string;
  @Prop() thumbnailUrl?: string;
}

@Schema({ _id: false })
export class NotificationCooldowns {
  @Prop() seeker?: Date;
  @Prop() lister?: Date;
}

@Schema({ timestamps: true, collection: 'conversations' })
export class Conversation {
  @Prop({ type: Types.ObjectId, ref: 'Listing', required: true, index: true }) listingId!: Types.ObjectId;
  @Prop({ type: Types.ObjectId, ref: 'Lead', required: true, unique: true }) leadId!: Types.ObjectId;
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true }) seekerId!: Types.ObjectId;
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true }) listerId!: Types.ObjectId;
  @Prop({ required: true, trim: true }) seekerName!: string;
  @Prop({ required: true, trim: true }) listerName!: string;
  @Prop({ type: ListingSnapshot, required: true }) listingSnapshot!: ListingSnapshot;
  @Prop({ enum: CONVERSATION_STATUSES, default: 'open' }) status!: ConversationStatus;
  @Prop({ default: '', maxlength: 200 }) lastMessagePreview!: string;
  @Prop({ default: () => new Date(), index: true }) lastMessageAt!: Date;
  @Prop({ type: Types.ObjectId, ref: 'User' }) lastSenderId?: Types.ObjectId;
  @Prop({ default: 0, min: 0 }) seekerUnreadCount!: number;
  @Prop({ default: 0, min: 0 }) listerUnreadCount!: number;
  @Prop({ default: false }) contactSharedByLister!: boolean;
  @Prop() firstResponseAt?: Date;
  @Prop() reportedAt?: Date;
  @Prop({ type: NotificationCooldowns, default: {} }) lastEmailNotifiedAt!: NotificationCooldowns;
  createdAt!: Date;
  updatedAt!: Date;
}

export const ConversationSchema = SchemaFactory.createForClass(Conversation);
ConversationSchema.index({ listingId: 1, seekerId: 1 }, { unique: true });
ConversationSchema.index({ listerId: 1, lastMessageAt: -1 });
ConversationSchema.index({ seekerId: 1, lastMessageAt: -1 });
