import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import { VERIFICATION_TYPES, VerificationType } from '../common/types/enums';

@Schema({ _id: true })
export class VerificationDocument {
  @Prop({ required: true }) storageId!: string; // GridFS id; never exposed as a URL
  @Prop({ required: true }) mime!: string;
  @Prop({ required: true }) size!: number;
  @Prop({ required: true }) originalName!: string;
  @Prop({ default: () => new Date() }) uploadedAt!: Date;
}

/** A real sub-schema so every document gets its own _id (used to address it in the streaming endpoints). */
export const VerificationDocumentSchema = SchemaFactory.createForClass(VerificationDocument);

@Schema({ timestamps: true, collection: 'verifications' })
export class Verification {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true }) userId!: Types.ObjectId;
  @Prop({ required: true, enum: VERIFICATION_TYPES }) type!: VerificationType;
  @Prop({ type: Types.ObjectId, ref: 'Listing' }) listingId?: Types.ObjectId;
  @Prop({ enum: ['pending_review', 'verified', 'rejected', 'resubmission_required'], default: 'pending_review', index: true }) status!: string;
  @Prop({ type: [VerificationDocumentSchema], default: [] }) documents!: VerificationDocument[];
  @Prop({ maxlength: 1000 }) submitterNote?: string;
  @Prop() submittedAt!: Date;
  @Prop() reviewedAt?: Date;
  @Prop() reviewedBy?: string;
  /** Visible to the submitter. */
  @Prop({ maxlength: 1000 }) reviewMessage?: string;
  /** Internal; admins only. */
  @Prop({ maxlength: 2000 }) internalNotes?: string;
  /** When set, documents are due for deletion (see README retention policy). */
  @Prop() documentsPurgeAfter?: Date;
  createdAt!: Date;
}
export const VerificationSchema = SchemaFactory.createForClass(Verification);
VerificationSchema.index({ status: 1, submittedAt: 1 });
VerificationSchema.index({ documentsPurgeAfter: 1 }, { sparse: true });
