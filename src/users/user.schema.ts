import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { ACCOUNT_STATUSES, AccountStatus, USER_ROLES, UserRole } from '../common/types/enums';

@Schema({ timestamps: true, collection: 'users' })
export class User {
  @Prop({ required: true, trim: true, maxlength: 120 }) name!: string;
  @Prop({ required: true, unique: true, lowercase: true, trim: true }) email!: string;
  @Prop() emailVerifiedAt?: Date;
  @Prop({ select: false }) passwordHash?: string;
  @Prop({ unique: true, sparse: true }) googleSubject?: string;
  @Prop({ trim: true, maxlength: 30 }) phone?: string;
  @Prop() profilePhotoUrl?: string;
  @Prop({ enum: USER_ROLES, default: 'seeker' }) role!: UserRole;
  @Prop({ enum: ACCOUNT_STATUSES, default: 'pending_verification' }) accountStatus!: AccountStatus;
  /** Set only by an authorised admin review. Never client-writable. */
  @Prop({ default: false }) isVerified!: boolean;
  /** Onboarding intent only; grants no permissions. */
  @Prop({ enum: ['seeker', 'owner', 'agent'] }) requestedAccountType?: string;
  @Prop() lastLoginAt?: Date;
  @Prop({ select: false }) emailVerifyTokenHash?: string;
  @Prop({ select: false }) emailVerifyExpiresAt?: Date;
  @Prop({ select: false }) resetTokenHash?: string;
  @Prop({ select: false }) resetTokenExpiresAt?: Date;
  createdAt!: Date;
  updatedAt!: Date;
}
export type UserDocument = HydratedDocument<User>;
export const UserSchema = SchemaFactory.createForClass(User);

export function toPublicUser(u: any) {
  return {
    id: String(u._id ?? u.id),
    name: u.name,
    email: u.email,
    emailVerified: !!u.emailVerifiedAt,
    googleLinked: !!u.googleSubject,
    phone: u.phone,
    profilePhotoUrl: u.profilePhotoUrl,
    role: u.role,
    accountStatus: u.accountStatus,
    isVerified: !!u.isVerified,
    requestedAccountType: u.requestedAccountType,
    hasPassword: undefined as undefined,
    createdAt: u.createdAt,
    lastLoginAt: u.lastLoginAt,
  };
}
