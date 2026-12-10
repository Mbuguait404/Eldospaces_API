import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import { BOOKING_STATUSES, BookingStatus } from '../common/types/enums';

@Schema({ timestamps: true, collection: 'bookings' })
export class Booking {
  @Prop({ type: Types.ObjectId, ref: 'Listing', required: true, index: true }) listingId!: Types.ObjectId;
  @Prop({ required: true }) listingTitle!: string;
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true }) hostId!: Types.ObjectId;
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true }) guestId!: Types.ObjectId;
  @Prop({ type: Types.ObjectId, ref: 'Conversation', index: true }) conversationId?: Types.ObjectId;
  @Prop({ required: true, trim: true, maxlength: 120 }) guestName!: string;
  @Prop({ trim: true, lowercase: true }) guestEmail?: string;
  @Prop({ trim: true, maxlength: 30 }) guestPhone?: string;
  @Prop({ required: true, min: 1 }) guests!: number;
  /** Stored as UTC midnight of the calendar date. */
  @Prop({ required: true }) checkIn!: Date;
  @Prop({ required: true }) checkOut!: Date;
  @Prop({ required: true }) nights!: number;
  @Prop({ required: true }) nightlyRate!: number;
  @Prop({ default: 0 }) cleaningFee!: number;
  @Prop({ required: true }) total!: number;
  @Prop({ default: 'KES' }) currency!: string;
  @Prop({ maxlength: 1000 }) specialRequests?: string;
  @Prop({ enum: BOOKING_STATUSES, default: 'requested', index: true }) status!: BookingStatus;
  @Prop({ maxlength: 1000 }) hostMessage?: string;
  @Prop({ type: Types.ObjectId }) cancelledBy?: Types.ObjectId;
  @Prop({ maxlength: 500 }) cancelReason?: string;
  @Prop() respondedAt?: Date;
  /** Phase 1: no payment is collected or implied. Future payment records will live in their own collection. */
  @Prop({ default: 'not_collected', enum: ['not_collected'] }) paymentStatus!: string;
  createdAt!: Date;
  updatedAt!: Date;
}
export const BookingSchema = SchemaFactory.createForClass(Booking);
BookingSchema.index({ hostId: 1, status: 1, createdAt: -1 });
BookingSchema.index({ guestId: 1, createdAt: -1 });

/** One document per reserved night; the unique index is the concurrency-safe double-booking guard. */
@Schema({ collection: 'booking_nights' })
export class BookingNight {
  @Prop({ type: Types.ObjectId, required: true }) listingId!: Types.ObjectId;
  @Prop({ required: true }) night!: Date;
  @Prop({ type: Types.ObjectId, required: true, index: true }) bookingId!: Types.ObjectId;
}
export const BookingNightSchema = SchemaFactory.createForClass(BookingNight);
BookingNightSchema.index({ listingId: 1, night: 1 }, { unique: true });
