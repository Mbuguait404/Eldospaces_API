import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import {
  MODERATION_STATUSES, ModerationStatus, PROPERTY_CATEGORIES, PROPERTY_STATUSES, PropertyCategory, PropertyStatus,
  TRANSACTION_TYPES, TransactionType, VERIFICATION_STATUSES, VerificationStatus,
} from '../common/types/enums';

@Schema({ _id: false })
export class GeoLocation {
  @Prop({ default: 'Uasin Gishu', trim: true }) county!: string;
  @Prop({ required: true, trim: true }) town!: string;
  @Prop({ trim: true }) estate?: string;
  /** Approximate coordinates only (callers should round/jitter before storing). */
  @Prop() lat?: number;
  @Prop() lng?: number;
  @Prop({ trim: true }) landmark?: string;
}

@Schema({ _id: false })
export class ListingImage {
  @Prop({ required: true }) url!: string;
  @Prop() publicId?: string;
  @Prop() caption?: string;
}

@Schema({ _id: false })
export class ShortStayDetails {
  @Prop({ required: true, min: 1 }) maxGuests!: number;
  @Prop({ default: 1, min: 1 }) minNights!: number;
  @Prop({ min: 0, default: 0 }) cleaningFee!: number;
  @Prop() checkInTime?: string;
  @Prop() checkOutTime?: string;
  @Prop({ type: [String], default: [] }) houseRules!: string[];
}

@Schema({ _id: false })
export class CommercialDetails {
  @Prop() commercialType?: string;
  @Prop() floorArea?: number;
  @Prop() parkingSpaces?: number;
}

@Schema({ timestamps: true, collection: 'listings' })
export class Listing {
  @Prop({ required: true, trim: true, maxlength: 150 }) title!: string;
  @Prop({ required: true, unique: true }) slug!: string;
  @Prop({ required: true, maxlength: 5000 }) description!: string;
  @Prop({ required: true, enum: PROPERTY_CATEGORIES }) category!: PropertyCategory;
  @Prop({ required: true, enum: TRANSACTION_TYPES }) transactionType!: TransactionType;
  @Prop({ required: true, min: 1 }) price!: number;
  @Prop({ default: 'KES' }) currency!: string;
  @Prop({ enum: ['month', 'night', 'year', 'total'], required: true }) pricePeriod!: string;
  @Prop({ min: 0 }) deposit?: number;
  @Prop({ min: 0 }) bedrooms?: number;
  @Prop({ min: 0 }) bathrooms?: number;
  @Prop({ min: 0 }) rooms?: number;
  @Prop({ min: 0 }) sizeSqm?: number;
  @Prop({ min: 0 }) landSizeAcres?: number;
  @Prop({ enum: ['furnished', 'semi_furnished', 'unfurnished'] }) furnishing?: string;
  @Prop({ type: [String], default: [] }) amenities!: string[];
  @Prop({ type: [String], default: [] }) features!: string[];
  @Prop({ type: GeoLocation, required: true }) location!: GeoLocation;
  /** Never returned by public DTOs. select:false keeps it out of normal reads. */
  @Prop({ select: false, trim: true, maxlength: 300 }) exactAddress?: string;
  @Prop({ type: [ListingImage], default: [] }) images!: ListingImage[];
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true }) listerId!: Types.ObjectId;
  @Prop({ enum: PROPERTY_STATUSES, default: 'draft' }) status!: PropertyStatus;
  @Prop({ enum: MODERATION_STATUSES, default: 'pending' }) moderationStatus!: ModerationStatus;
  @Prop({ enum: VERIFICATION_STATUSES, default: 'not_submitted' }) verificationStatus!: VerificationStatus;
  @Prop({ default: false }) isPropertyVerified!: boolean;
  @Prop({ default: false }) featured!: boolean;
  @Prop() publishedAt?: Date;
  @Prop({ default: () => new Date() }) lastAvailabilityCheck!: Date;
  @Prop({ type: ShortStayDetails }) shortStay?: ShortStayDetails;
  @Prop({ type: CommercialDetails }) commercial?: CommercialDetails;
  @Prop({ default: 0 }) viewsCount!: number;
  @Prop({ default: 0 }) inquiriesCount!: number;
  @Prop({ default: 0 }) reportsCount!: number;
  createdAt!: Date;
  updatedAt!: Date;
}
export type ListingDocument = HydratedDocument<Listing>;
export const ListingSchema = SchemaFactory.createForClass(Listing);
ListingSchema.index({ title: 'text', description: 'text', 'location.town': 'text', 'location.estate': 'text' }, { weights: { title: 5, 'location.estate': 3, 'location.town': 3, description: 1 } });
ListingSchema.index({ status: 1, moderationStatus: 1, category: 1, transactionType: 1, 'location.county': 1, 'location.town': 1 });
ListingSchema.index({ status: 1, moderationStatus: 1, price: 1 });
ListingSchema.index({ featured: -1, publishedAt: -1 });
ListingSchema.index({ lastAvailabilityCheck: 1 });

@Schema({ timestamps: true, collection: 'listing_reports' })
export class ListingReport {
  @Prop({ type: Types.ObjectId, ref: 'Listing', required: true, index: true }) listingId!: Types.ObjectId;
  @Prop({ type: Types.ObjectId, ref: 'User' }) reporterId?: Types.ObjectId;
  @Prop({ required: true, enum: ['scam', 'inaccurate', 'unavailable', 'duplicate', 'inappropriate', 'other'] }) reason!: string;
  @Prop({ maxlength: 1000 }) details?: string;
  @Prop({ enum: ['open', 'resolved', 'dismissed'], default: 'open', index: true }) status!: string;
  @Prop() resolvedBy?: string;
  createdAt!: Date;
}
export const ListingReportSchema = SchemaFactory.createForClass(ListingReport);
