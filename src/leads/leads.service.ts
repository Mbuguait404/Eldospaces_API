import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Lead } from './lead.schema';
import { ListingsService } from '../listings/listings.service';
import { AuthUser } from '../common/decorators';
import { assertObjectId, pageMeta } from '../common/dto';
import { LeadChannel, LeadOutcome, LeadStatus } from '../common/types/enums';

/** Allowed CRM transitions. Forward steps plus closing; no reopening of closed leads. */
export const LEAD_TRANSITIONS: Record<LeadStatus, LeadStatus[]> = {
  new_enquiry: ['contacted', 'closed'],
  contacted: ['viewing_arranged', 'outcome_recorded', 'closed'],
  viewing_arranged: ['contacted', 'outcome_recorded', 'closed'],
  outcome_recorded: ['closed'],
  closed: [],
};

const isAdmin = (u: AuthUser) => u.role === 'admin' || u.role === 'superadmin';

@Injectable()
export class LeadsService {
  constructor(@InjectModel(Lead.name) private model: Model<Lead>, private listings: ListingsService) {}

  async create(user: AuthUser, dto: { listingId: string; name: string; email?: string; phone?: string; contactChannel?: LeadChannel; message?: string; viewingAt?: string }) {
    const listing = await this.listings.findEligibleForEnquiry(dto.listingId);
    if (String(listing.listerId) === user.id) throw new BadRequestException('You cannot enquire on your own listing');
    const viewingAt = dto.viewingAt ? new Date(dto.viewingAt) : undefined;
    if (viewingAt && viewingAt.getTime() < Date.now() - 60_000) throw new BadRequestException('Proposed viewing time is in the past');
    const now = new Date();
    const lead = await this.model.create({
      listingId: listing._id, listingTitle: listing.title, listerId: listing.listerId,
      seekerId: new Types.ObjectId(user.id),
      seekerName: dto.name, seekerEmail: dto.email ?? user.email, seekerPhone: dto.phone,
      contactChannel: dto.contactChannel ?? 'phone', message: dto.message, viewingAt,
      status: 'new_enquiry',
      lastActivityAt: now,
    });
    await this.listings.incrementInquiries(String(listing._id)); // only after the lead exists
    return this.toDto(lead.toObject());
  }

  /** Creates a lead anchored to an in-app chat thread and increments listing inquiries once. */
  async createFromChat(input: {
    listingId: Types.ObjectId;
    listingTitle: string;
    listerId: Types.ObjectId;
    seekerId: Types.ObjectId;
    seekerName: string;
    seekerEmail?: string;
    seekerPhone?: string;
    message: string;
    viewingAt?: Date;
  }) {
    const now = new Date();
    const lead = await this.model.create({
      listingId: input.listingId,
      listingTitle: input.listingTitle,
      listerId: input.listerId,
      seekerId: input.seekerId,
      seekerName: input.seekerName,
      seekerEmail: input.seekerEmail,
      seekerPhone: input.seekerPhone,
      contactChannel: 'in_app_chat',
      message: input.message.slice(0, 1000),
      viewingAt: input.viewingAt,
      status: 'new_enquiry',
      lastActivityAt: now,
    });
    await this.listings.incrementInquiries(String(input.listingId));
    return lead;
  }

  async linkConversation(leadId: Types.ObjectId | string, conversationId: Types.ObjectId) {
    await this.model.updateOne({ _id: leadId }, { $set: { conversationId } });
  }

  async findById(leadId: Types.ObjectId | string) {
    return this.model.findById(leadId).lean();
  }

  /**
   * Automatically moves new_enquiry -> contacted on the lister's first chat reply,
   * recording firstResponseAt for SLA tracking.
   */
  async recordListerReply(leadId: Types.ObjectId | string, repliedAt = new Date()): Promise<{ transitionedToContacted: boolean; firstResponseAt?: Date }> {
    const lead = await this.model.findById(leadId);
    if (!lead) return { transitionedToContacted: false };
    let transitioned = false;
    if (lead.status === 'new_enquiry') {
      lead.status = 'contacted';
      transitioned = true;
    }
    if (!lead.firstResponseAt) lead.firstResponseAt = repliedAt;
    lead.lastActivityAt = repliedAt;
    await lead.save();
    return { transitionedToContacted: transitioned, firstResponseAt: lead.firstResponseAt };
  }

  /** Advances the lead to viewing_arranged when a viewing proposal is confirmed in chat. */
  async confirmViewingFromChat(leadId: Types.ObjectId | string, viewingAt: Date): Promise<Lead | null> {
    const lead = await this.model.findById(leadId);
    if (!lead) return null;
    if (lead.status === 'closed' || lead.status === 'outcome_recorded') {
      throw new ConflictException(`Cannot schedule viewing on a ${lead.status} lead`);
    }
    if (lead.status === 'new_enquiry' || lead.status === 'contacted' || lead.status === 'viewing_arranged') {
      lead.status = 'viewing_arranged';
    }
    lead.viewingAt = viewingAt;
    if (!lead.firstResponseAt) lead.firstResponseAt = new Date();
    lead.lastActivityAt = new Date();
    await lead.save();
    return lead.toObject();
  }

  async touchActivity(leadId: Types.ObjectId | string, at = new Date()) {
    await this.model.updateOne({ _id: leadId }, { $set: { lastActivityAt: at } });
  }

  toDto(l: any) {
    return {
      id: String(l._id), listingId: String(l.listingId), listingTitle: l.listingTitle,
      conversationId: l.conversationId ? String(l.conversationId) : undefined,
      seekerName: l.seekerName, seekerEmail: l.seekerEmail, seekerPhone: l.seekerPhone,
      contactChannel: l.contactChannel, message: l.message, status: l.status, outcome: l.outcome,
      viewingAt: l.viewingAt, firstResponseAt: l.firstResponseAt, lastActivityAt: l.lastActivityAt,
      notes: l.notes, createdAt: l.createdAt, updatedAt: l.updatedAt,
    };
  }

  async list(user: AuthUser, q: { page: number; limit: number; status?: string; listingId?: string }) {
    const filter: Record<string, unknown> = isAdmin(user) ? {} : { listerId: new Types.ObjectId(user.id) };
    if (q.status) filter.status = q.status;
    if (q.listingId) { assertObjectId(q.listingId, 'listingId'); filter.listingId = new Types.ObjectId(q.listingId); }
    const [items, total] = await Promise.all([
      this.model.find(filter).sort({ createdAt: -1 }).skip((q.page - 1) * q.limit).limit(q.limit).lean(),
      this.model.countDocuments(filter),
    ]);
    return { items: items.map((l) => this.toDto(l)), meta: pageMeta(total, q.page, q.limit) };
  }

  async listMine(user: AuthUser, q: { page: number; limit: number; status?: string }) {
    const filter: Record<string, unknown> = { seekerId: new Types.ObjectId(user.id) };
    if (q.status) filter.status = q.status;
    const [items, total] = await Promise.all([
      this.model.find(filter).sort({ lastActivityAt: -1, createdAt: -1 }).skip((q.page - 1) * q.limit).limit(q.limit).lean(),
      this.model.countDocuments(filter),
    ]);
    return { items: items.map((l) => this.toDto(l)), meta: pageMeta(total, q.page, q.limit) };
  }

  async updateStatus(user: AuthUser, id: string, dto: { status: LeadStatus; outcome?: LeadOutcome; notes?: string; viewingAt?: string }) {
    assertObjectId(id);
    const lead = await this.model.findById(id);
    if (!lead) throw new NotFoundException('Lead not found');
    if (String(lead.listerId) !== user.id && !isAdmin(user)) throw new ForbiddenException('Not your lead');
    if (dto.status !== lead.status && !LEAD_TRANSITIONS[lead.status].includes(dto.status))
      throw new ConflictException(`Cannot move a lead from ${lead.status} to ${dto.status}`);
    if (dto.status === 'outcome_recorded' && !dto.outcome) throw new BadRequestException('An outcome is required when recording an outcome');
    if (dto.status === 'viewing_arranged' && !dto.viewingAt && !lead.viewingAt) throw new BadRequestException('viewingAt is required when arranging a viewing');
    lead.status = dto.status;
    if (dto.outcome) lead.outcome = dto.outcome;
    if (dto.notes !== undefined) lead.notes = dto.notes;
    if (dto.viewingAt) lead.viewingAt = new Date(dto.viewingAt);
    lead.lastActivityAt = new Date();
    await lead.save();
    return this.toDto(lead.toObject());
  }
}
