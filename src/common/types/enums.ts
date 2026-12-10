export const USER_ROLES = ['seeker', 'owner', 'agent', 'admin', 'superadmin'] as const;
export type UserRole = (typeof USER_ROLES)[number];
export const ACCOUNT_STATUSES = ['active', 'suspended', 'pending_verification'] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export const PROPERTY_CATEGORIES = ['house', 'apartment', 'bedsetter', 'land', 'commercial', 'short_stay'] as const;
export type PropertyCategory = (typeof PROPERTY_CATEGORIES)[number];
export const TRANSACTION_TYPES = ['rent', 'sale', 'short_stay'] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];
export const PROPERTY_STATUSES = ['available', 'unavailable', 'rented', 'sold', 'draft'] as const;
export type PropertyStatus = (typeof PROPERTY_STATUSES)[number];
export const VERIFICATION_STATUSES = ['not_submitted', 'pending_review', 'verified', 'rejected', 'resubmission_required'] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];
/** Moderation visibility gate: only 'approved' listings appear publicly. */
export const MODERATION_STATUSES = ['pending', 'approved', 'rejected', 'suspended'] as const;
export type ModerationStatus = (typeof MODERATION_STATUSES)[number];

export const LEAD_CHANNELS = ['in_app_chat', 'phone', 'whatsapp', 'email'] as const;
export type LeadChannel = (typeof LEAD_CHANNELS)[number];
export const LEAD_STATUSES = ['new_enquiry', 'contacted', 'viewing_arranged', 'outcome_recorded', 'closed'] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];
export const LEAD_OUTCOMES = ['rented', 'sold', 'not_interested', 'pending'] as const;
export type LeadOutcome = (typeof LEAD_OUTCOMES)[number];

export const CONVERSATION_STATUSES = ['open', 'archived', 'closed'] as const;
export type ConversationStatus = (typeof CONVERSATION_STATUSES)[number];
export const CHAT_MESSAGE_TYPES = [
  'text',
  'quick_question',
  'viewing_proposal',
  'viewing_response',
  'contact_share',
  'system_event',
] as const;
export type ChatMessageType = (typeof CHAT_MESSAGE_TYPES)[number];

export const BOOKING_STATUSES = ['requested', 'accepted', 'declined', 'cancelled', 'completed'] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const VERIFICATION_TYPES = ['property_ownership', 'agent_credentials', 'identity'] as const;
export type VerificationType = (typeof VERIFICATION_TYPES)[number];

/** Allowed transaction types per category (enforced on the server). */
export const CATEGORY_TRANSACTIONS: Record<PropertyCategory, TransactionType[]> = {
  apartment: ['rent', 'sale'],
  bedsetter: ['rent'],
  house: ['rent', 'sale'],
  commercial: ['rent', 'sale'],
  land: ['sale'],
  short_stay: ['short_stay'],
};

export const STALE_AFTER_DAYS = 21;
