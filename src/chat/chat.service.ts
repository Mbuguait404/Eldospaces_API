import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  MessageEvent,
  NotFoundException,
  OnModuleDestroy,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Observable, Subject } from 'rxjs';
import { Conversation } from './conversation.schema';
import { ChatMessage } from './chat-message.schema';
import {
  QUICK_QUESTION_PROMPTS,
  QuickQuestionKey,
  getParticipantRole,
  previewText,
  shouldSendEmailNudge,
} from './chat.logic';
import { ListingsService } from '../listings/listings.service';
import { LeadsService } from '../leads/leads.service';
import { Lead } from '../leads/lead.schema';
import { User } from '../users/user.schema';
import { EmailService } from '../notifications/email.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { APP_CONFIG, AppConfig } from '../config/configuration';
import { AuthUser } from '../common/decorators';
import { assertObjectId, pageMeta } from '../common/dto';
import { ChatMessageType, LeadStatus } from '../common/types/enums';

@Injectable()
export class ChatService implements OnModuleDestroy {
  private readonly streams = new Map<string, Set<Subject<MessageEvent>>>();

  constructor(
    @InjectModel(Conversation.name) private conversations: Model<Conversation>,
    @InjectModel(ChatMessage.name) private messages: Model<ChatMessage>,
    @InjectModel(User.name) private users: Model<User>,
    @InjectModel(Lead.name) private leadsModel: Model<Lead>,
    private listings: ListingsService,
    private leads: LeadsService,
    private email: EmailService,
    private audit: AuditLogsService,
    @Inject(APP_CONFIG) private cfg: AppConfig,
  ) {}

  onModuleDestroy() {
    for (const set of this.streams.values()) {
      for (const subj of set) subj.complete();
    }
    this.streams.clear();
  }

  streamForUser(userId: string): Observable<MessageEvent> {
    return new Observable<MessageEvent>((subscriber) => {
      const subj = new Subject<MessageEvent>();
      let set = this.streams.get(userId);
      if (!set) {
        set = new Set();
        this.streams.set(userId, set);
      }
      set.add(subj);
      const sub = subj.subscribe(subscriber);
      // Initial handshake event so clients know the stream is active.
      subscriber.next({ type: 'chat.ready', data: { connectedAt: new Date().toISOString() } });
      return () => {
        sub.unsubscribe();
        set?.delete(subj);
        if (set && set.size === 0) this.streams.delete(userId);
      };
    });
  }

  private emitToUser(userId: string, type: string, data: Record<string, unknown>) {
    const set = this.streams.get(userId);
    if (!set) return;
    for (const subj of set) {
      subj.next({ type, data });
    }
  }

  private parseFutureDate(iso?: string): Date | undefined {
    if (!iso) return undefined;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) throw new BadRequestException('Invalid viewingAt timestamp');
    if (d.getTime() < Date.now() - 60_000) throw new BadRequestException('Proposed viewing time is in the past');
    return d;
  }

  private toMessageDto(m: any) {
    return {
      id: String(m._id),
      conversationId: String(m.conversationId),
      senderId: m.senderId ? String(m.senderId) : undefined,
      senderRole: m.senderRole,
      type: m.type,
      body: m.body,
      metadata: m.metadata,
      readAt: m.readAt,
      createdAt: m.createdAt,
    };
  }

  private toConversationDto(c: any, viewerId: string, lead?: any) {
    const role = String(c.seekerId) === viewerId ? 'seeker' : 'lister';
    return {
      id: String(c._id),
      listingId: String(c.listingId),
      leadId: String(c.leadId),
      seekerId: String(c.seekerId),
      listerId: String(c.listerId),
      seekerName: c.seekerName,
      listerName: c.listerName,
      viewerRole: role,
      listingSnapshot: c.listingSnapshot,
      status: c.status,
      lastMessagePreview: c.lastMessagePreview,
      lastMessageAt: c.lastMessageAt,
      lastSenderId: c.lastSenderId ? String(c.lastSenderId) : undefined,
      unreadCount: role === 'seeker' ? (c.seekerUnreadCount ?? 0) : (c.listerUnreadCount ?? 0),
      seekerUnreadCount: c.seekerUnreadCount ?? 0,
      listerUnreadCount: c.listerUnreadCount ?? 0,
      contactSharedByLister: Boolean(c.contactSharedByLister),
      firstResponseAt: c.firstResponseAt,
      leadStatus: (lead?.status ?? 'new_enquiry') as LeadStatus,
      leadOutcome: lead?.outcome,
      viewingAt: lead?.viewingAt,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
    };
  }

  private async maybeNotifyPeerByEmail(
    conv: any,
    recipientId: string,
    recipientRole: 'seeker' | 'lister',
    senderName: string,
    messageBody: string,
  ) {
    const lastSent = recipientRole === 'seeker' ? conv.lastEmailNotifiedAt?.seeker : conv.lastEmailNotifiedAt?.lister;
    if (!shouldSendEmailNudge(lastSent)) return;
    const recipient = await this.users.findById(recipientId).select('email name').lean();
    if (!recipient?.email) return;

    const now = new Date();
    const field = recipientRole === 'seeker' ? 'lastEmailNotifiedAt.seeker' : 'lastEmailNotifiedAt.lister';
    await this.conversations.updateOne({ _id: conv._id }, { $set: { [field]: now } });

    const url = `${this.cfg.frontendUrl}?thread=${String(conv._id)}`;
    await this.email.send({
      to: recipient.email,
      subject: `New EldoSpaces message about "${conv.listingSnapshot?.title ?? 'a listing'}"`,
      text: [
        `Hi ${recipient.name || 'there'},`,
        '',
        `${senderName} sent you a message on EldoSpaces regarding "${conv.listingSnapshot?.title ?? 'a property'}":`,
        `"${previewText(messageBody, 240)}"`,
        '',
        `Reply in your EldoSpaces inbox to keep your conversation and viewing history tracked:`,
        url,
      ].join('\n'),
    });
  }

  async startOrSend(
    user: AuthUser,
    dto: {
      listingId: string;
      body?: string;
      quickQuestionKey?: QuickQuestionKey;
      viewingAt?: string;
    },
  ) {
    const listing = await this.listings.findEligibleForEnquiry(dto.listingId);
    if (String(listing.listerId) === user.id) {
      throw new BadRequestException('You cannot start a chat on your own listing');
    }

    const viewingAt = this.parseFutureDate(dto.viewingAt);
    const starterBody = dto.body?.trim()
      || (dto.quickQuestionKey ? QUICK_QUESTION_PROMPTS[dto.quickQuestionKey] : undefined);
    if (!starterBody) {
      throw new BadRequestException('Provide a message or select a quick question');
    }

    const existing = await this.conversations.findOne({
      listingId: listing._id,
      seekerId: new Types.ObjectId(user.id),
    });

    if (existing) {
      const msgResult = await this.sendMessage(user, String(existing._id), {
        body: starterBody,
        type: viewingAt ? 'viewing_proposal' : dto.quickQuestionKey ? 'quick_question' : 'text',
        quickQuestionKey: dto.quickQuestionKey,
        viewingAt: viewingAt?.toISOString(),
      });
      const convDetail = await this.getConversation(user, String(existing._id));
      return { conversation: convDetail, message: msgResult.message, isNewThread: false };
    }

    const [seekerUser, listerUser] = await Promise.all([
      this.users.findById(user.id).select('name email phone').lean(),
      this.users.findById(listing.listerId).select('name email phone').lean(),
    ]);
    const seekerName = seekerUser?.name || user.name || 'EldoSpaces Seeker';
    const listerName = listerUser?.name || 'Property Owner';

    const lead = await this.leads.createFromChat({
      listingId: listing._id,
      listingTitle: listing.title,
      listerId: listing.listerId,
      seekerId: new Types.ObjectId(user.id),
      seekerName,
      seekerEmail: seekerUser?.email || user.email,
      seekerPhone: seekerUser?.phone,
      message: starterBody,
      viewingAt,
    });

    const now = new Date();
    const conv = await this.conversations.create({
      listingId: listing._id,
      leadId: lead._id,
      seekerId: new Types.ObjectId(user.id),
      listerId: listing.listerId,
      seekerName,
      listerName,
      listingSnapshot: {
        title: listing.title,
        slug: listing.slug,
        price: listing.price,
        pricePeriod: listing.pricePeriod,
        transactionType: listing.transactionType,
        category: listing.category,
        estate: listing.location?.estate,
        town: listing.location?.town ?? 'Eldoret',
        thumbnailUrl: listing.images?.[0]?.url,
      },
      status: 'open',
      lastMessagePreview: previewText(starterBody),
      lastMessageAt: now,
      lastSenderId: new Types.ObjectId(user.id),
      seekerUnreadCount: 0,
      listerUnreadCount: 1,
      contactSharedByLister: false,
    });

    await this.leads.linkConversation(lead._id, conv._id);

    const msgType: ChatMessageType = viewingAt
      ? 'viewing_proposal'
      : dto.quickQuestionKey
        ? 'quick_question'
        : 'text';

    const message = await this.messages.create({
      conversationId: conv._id,
      senderId: new Types.ObjectId(user.id),
      senderRole: 'seeker',
      type: msgType,
      body: starterBody,
      metadata: {
        ...(dto.quickQuestionKey ? { quickQuestionKey: dto.quickQuestionKey } : {}),
        ...(viewingAt ? { viewingAt: viewingAt.toISOString() } : {}),
      },
    });

    const convDto = this.toConversationDto(conv.toObject(), user.id, lead.toObject());
    const msgDto = this.toMessageDto(message.toObject());

    this.emitToUser(String(listing.listerId), 'chat.message', {
      conversationId: String(conv._id),
      message: msgDto,
      leadStatus: lead.status,
    });
    await this.maybeNotifyPeerByEmail(conv, String(listing.listerId), 'lister', seekerName, starterBody);

    return { conversation: convDto, message: msgDto, isNewThread: true };
  }

  async listConversations(
    user: AuthUser,
    q: { page: number; limit: number; scope?: 'all' | 'seeker' | 'lister'; listingId?: string; unreadOnly?: boolean },
  ) {
    const uid = new Types.ObjectId(user.id);
    const filter: Record<string, unknown> =
      q.scope === 'seeker'
        ? { seekerId: uid }
        : q.scope === 'lister'
          ? { listerId: uid }
          : { $or: [{ seekerId: uid }, { listerId: uid }] };

    if (q.listingId) {
      assertObjectId(q.listingId, 'listingId');
      filter.listingId = new Types.ObjectId(q.listingId);
    }
    if (q.unreadOnly) {
      if (q.scope === 'seeker') filter.seekerUnreadCount = { $gt: 0 };
      else if (q.scope === 'lister') filter.listerUnreadCount = { $gt: 0 };
      else {
        filter.$and = [
          {
            $or: [
              { seekerId: uid, seekerUnreadCount: { $gt: 0 } },
              { listerId: uid, listerUnreadCount: { $gt: 0 } },
            ],
          },
        ];
      }
    }

    const [items, total, allForUnread] = await Promise.all([
      this.conversations
        .find(filter)
        .sort({ lastMessageAt: -1 })
        .skip((q.page - 1) * q.limit)
        .limit(q.limit)
        .lean(),
      this.conversations.countDocuments(filter),
      this.conversations
        .find({ $or: [{ seekerId: uid }, { listerId: uid }] })
        .select('seekerId listerId seekerUnreadCount listerUnreadCount')
        .lean(),
    ]);

    const leadIds = items.map((c) => c.leadId);
    const leadDocs = leadIds.length
      ? await this.leadsModel.find({ _id: { $in: leadIds } }).lean()
      : [];
    const leadMap = new Map(leadDocs.map((l) => [String(l._id), l]));

    const totalUnread = allForUnread.reduce((acc, c) => {
      return acc + (String(c.seekerId) === user.id ? (c.seekerUnreadCount ?? 0) : (c.listerUnreadCount ?? 0));
    }, 0);

    return {
      items: items.map((c) => this.toConversationDto(c, user.id, leadMap.get(String(c.leadId)))),
      meta: { ...pageMeta(total, q.page, q.limit), totalUnread },
    };
  }

  async getConversation(user: AuthUser, id: string) {
    assertObjectId(id);
    const conv = await this.conversations.findById(id).lean();
    if (!conv) throw new NotFoundException('Conversation not found');
    getParticipantRole(conv, user.id);
    const lead = await this.leads.findById(conv.leadId);
    return this.toConversationDto(conv, user.id, lead);
  }

  async listMessages(user: AuthUser, id: string, q: { page: number; limit: number }) {
    assertObjectId(id);
    const conv = await this.conversations.findById(id);
    if (!conv) throw new NotFoundException('Conversation not found');
    const role = getParticipantRole(conv, user.id);

    // Mark peer messages as read and clear caller's unread counter.
    const now = new Date();
    const unreadField = role === 'seeker' ? 'seekerUnreadCount' : 'listerUnreadCount';
    const hadUnread = (role === 'seeker' ? conv.seekerUnreadCount : conv.listerUnreadCount) > 0;
    if (hadUnread) {
      await Promise.all([
        this.messages.updateMany(
          { conversationId: conv._id, senderId: { $ne: new Types.ObjectId(user.id) }, readAt: { $exists: false } },
          { $set: { readAt: now } },
        ),
        this.conversations.updateOne({ _id: conv._id }, { $set: { [unreadField]: 0 } }),
      ]);
      const peerId = role === 'seeker' ? String(conv.listerId) : String(conv.seekerId);
      this.emitToUser(peerId, 'chat.read', { conversationId: String(conv._id), readBy: role, readAt: now.toISOString() });
    }

    const [docs, total] = await Promise.all([
      this.messages
        .find({ conversationId: conv._id })
        .sort({ createdAt: 1 })
        .skip((q.page - 1) * q.limit)
        .limit(q.limit)
        .lean(),
      this.messages.countDocuments({ conversationId: conv._id }),
    ]);

    return {
      items: docs.map((m) => this.toMessageDto(m)),
      meta: pageMeta(total, q.page, q.limit),
    };
  }

  async sendMessage(
    user: AuthUser,
    id: string,
    dto: { body: string; type?: 'text' | 'quick_question' | 'viewing_proposal'; quickQuestionKey?: QuickQuestionKey; viewingAt?: string },
  ) {
    assertObjectId(id);
    const conv = await this.conversations.findById(id);
    if (!conv) throw new NotFoundException('Conversation not found');
    const role = getParticipantRole(conv, user.id);
    const lead = await this.leads.findById(conv.leadId);
    if (conv.status === 'closed' || lead?.status === 'closed') {
      throw new ConflictException('This conversation is closed');
    }

    const viewingAt = this.parseFutureDate(dto.viewingAt);
    const msgType: ChatMessageType = viewingAt ? 'viewing_proposal' : (dto.type ?? 'text');
    const body = dto.body.trim();
    if (!body) throw new BadRequestException('Message body cannot be empty');

    const now = new Date();
    const message = await this.messages.create({
      conversationId: conv._id,
      senderId: new Types.ObjectId(user.id),
      senderRole: role,
      type: msgType,
      body,
      metadata: {
        ...(dto.quickQuestionKey ? { quickQuestionKey: dto.quickQuestionKey } : {}),
        ...(viewingAt ? { viewingAt: viewingAt.toISOString() } : {}),
      },
    });

    conv.lastMessagePreview = previewText(body);
    conv.lastMessageAt = now;
    conv.lastSenderId = new Types.ObjectId(user.id);
    if (role === 'seeker') conv.listerUnreadCount = (conv.listerUnreadCount ?? 0) + 1;
    else conv.seekerUnreadCount = (conv.seekerUnreadCount ?? 0) + 1;

    let leadStatus: LeadStatus = (lead?.status ?? 'new_enquiry') as LeadStatus;
    if (role === 'lister') {
      const replySync = await this.leads.recordListerReply(conv.leadId, now);
      if (!conv.firstResponseAt && replySync.firstResponseAt) conv.firstResponseAt = replySync.firstResponseAt;
      if (replySync.transitionedToContacted) leadStatus = 'contacted';
    } else {
      await this.leads.touchActivity(conv.leadId, now);
    }
    await conv.save();

    const msgDto = this.toMessageDto(message.toObject());
    const peerId = role === 'seeker' ? String(conv.listerId) : String(conv.seekerId);
    const peerRole = role === 'seeker' ? 'lister' : 'seeker';
    const senderName = role === 'seeker' ? conv.seekerName : conv.listerName;

    this.emitToUser(peerId, 'chat.message', {
      conversationId: String(conv._id),
      message: msgDto,
      leadStatus,
    });
    await this.maybeNotifyPeerByEmail(conv, peerId, peerRole, senderName, body);

    return { message: msgDto, leadStatus, firstResponseAt: conv.firstResponseAt };
  }

  async respondToViewing(
    user: AuthUser,
    id: string,
    dto: { decision: 'accepted' | 'declined' | 'rescheduled'; viewingAt?: string; note?: string },
  ) {
    assertObjectId(id);
    const conv = await this.conversations.findById(id);
    if (!conv) throw new NotFoundException('Conversation not found');
    const role = getParticipantRole(conv, user.id);
    if (role !== 'lister') throw new ForbiddenException('Only the property lister can confirm or reschedule viewings');

    const lead = await this.leads.findById(conv.leadId);
    if (!lead || lead.status === 'closed') throw new ConflictException('This lead is closed');

    let effectiveViewingAt = this.parseFutureDate(dto.viewingAt) ?? lead.viewingAt;
    if ((dto.decision === 'accepted' || dto.decision === 'rescheduled') && !effectiveViewingAt) {
      throw new BadRequestException('A viewingAt date/time is required when accepting or rescheduling');
    }

    let updatedLeadStatus: LeadStatus = lead.status as LeadStatus;
    if (dto.decision === 'accepted' || dto.decision === 'rescheduled') {
      const updated = await this.leads.confirmViewingFromChat(conv.leadId, effectiveViewingAt!);
      if (updated) updatedLeadStatus = updated.status;
    } else {
      await this.leads.recordListerReply(conv.leadId, new Date());
      if (updatedLeadStatus === 'new_enquiry') updatedLeadStatus = 'contacted';
    }

    const label =
      dto.decision === 'accepted'
        ? `Viewing confirmed for ${effectiveViewingAt!.toLocaleString('en-KE', { timeZone: 'Africa/Nairobi' })}`
        : dto.decision === 'rescheduled'
          ? `New viewing time proposed: ${effectiveViewingAt!.toLocaleString('en-KE', { timeZone: 'Africa/Nairobi' })}`
          : 'Proposed viewing time declined';
    const body = dto.note?.trim() ? `${label} — ${dto.note.trim()}` : label;

    const now = new Date();
    const message = await this.messages.create({
      conversationId: conv._id,
      senderId: new Types.ObjectId(user.id),
      senderRole: 'lister',
      type: 'viewing_response',
      body,
      metadata: {
        viewingDecision: dto.decision,
        viewingAt: effectiveViewingAt?.toISOString(),
        leadStatus: updatedLeadStatus,
      },
    });

    conv.lastMessagePreview = previewText(body);
    conv.lastMessageAt = now;
    conv.lastSenderId = new Types.ObjectId(user.id);
    conv.seekerUnreadCount = (conv.seekerUnreadCount ?? 0) + 1;
    if (!conv.firstResponseAt) conv.firstResponseAt = now;
    await conv.save();

    const msgDto = this.toMessageDto(message.toObject());
    this.emitToUser(String(conv.seekerId), 'chat.message', {
      conversationId: String(conv._id),
      message: msgDto,
      leadStatus: updatedLeadStatus,
    });
    await this.maybeNotifyPeerByEmail(conv, String(conv.seekerId), 'seeker', conv.listerName, body);

    return {
      message: msgDto,
      leadStatus: updatedLeadStatus,
      viewingAt: effectiveViewingAt,
    };
  }

  async shareContact(user: AuthUser, id: string, requestId?: string) {
    assertObjectId(id);
    const conv = await this.conversations.findById(id);
    if (!conv) throw new NotFoundException('Conversation not found');
    const role = getParticipantRole(conv, user.id);
    if (role !== 'lister') throw new ForbiddenException('Only the property lister can share direct contact details');

    const lister = await this.users.findById(user.id).select('name phone email').lean();
    if (!lister?.phone && !lister?.email) {
      throw new BadRequestException('Add a phone number or email to your profile before sharing contact details');
    }

    const parts = [
      `${lister.name || 'Owner'} shared direct contact details:`,
      lister.phone ? `Phone/WhatsApp: ${lister.phone}` : null,
      lister.email ? `Email: ${lister.email}` : null,
    ].filter(Boolean);
    const body = parts.join(' ');

    const now = new Date();
    const message = await this.messages.create({
      conversationId: conv._id,
      senderId: new Types.ObjectId(user.id),
      senderRole: 'lister',
      type: 'contact_share',
      body,
      metadata: { sharedPhone: lister.phone, sharedEmail: lister.email },
    });

    conv.contactSharedByLister = true;
    conv.lastMessagePreview = previewText(body);
    conv.lastMessageAt = now;
    conv.lastSenderId = new Types.ObjectId(user.id);
    conv.seekerUnreadCount = (conv.seekerUnreadCount ?? 0) + 1;
    if (!conv.firstResponseAt) conv.firstResponseAt = now;
    await conv.save();

    await this.leads.recordListerReply(conv.leadId, now);
    await this.audit.record(user, 'chat.share_contact', 'conversation', String(conv._id), { listingId: String(conv.listingId) }, requestId);

    const msgDto = this.toMessageDto(message.toObject());
    this.emitToUser(String(conv.seekerId), 'chat.message', {
      conversationId: String(conv._id),
      message: msgDto,
      contactSharedByLister: true,
    });

    return { message: msgDto, contactSharedByLister: true };
  }

  async reportConversation(
    user: AuthUser,
    id: string,
    dto: { reason: string; details?: string },
    requestId?: string,
  ) {
    assertObjectId(id);
    const conv = await this.conversations.findById(id);
    if (!conv) throw new NotFoundException('Conversation not found');
    getParticipantRole(conv, user.id);

    conv.reportedAt = new Date();
    await conv.save();
    await this.audit.record(
      user,
      'chat.report',
      'conversation',
      String(conv._id),
      { listingId: String(conv.listingId), reason: dto.reason, details: dto.details },
      requestId,
    );

    return { message: 'Conversation reported to Trust & Safety.' };
  }

  /**
   * Ensures a conversation + trackable Lead exist for a short-stay booking
   * and appends a structured booking status card to the chat timeline.
   */
  async syncBookingEvent(input: {
    listing: any;
    guestId: string;
    guestName?: string;
    guestEmail?: string;
    guestPhone?: string;
    bookingId: string;
    bookingStatus: string;
    checkIn: string;
    checkOut: string;
    nights: number;
    guests: number;
    total: number;
    specialRequests?: string;
    hostMessage?: string;
    cancelReason?: string;
    actorRole: 'seeker' | 'lister' | 'system';
  }): Promise<string> {
    const listingId = input.listing._id;
    const listerId = input.listing.listerId;
    const guestObjectId = new Types.ObjectId(input.guestId);

    let conv = await this.conversations.findOne({ listingId, seekerId: guestObjectId });
    const [seekerUser, listerUser] = await Promise.all([
      this.users.findById(input.guestId).select('name email phone').lean(),
      this.users.findById(listerId).select('name email phone').lean(),
    ]);
    const seekerName = input.guestName || seekerUser?.name || 'EldoSpaces Guest';
    const listerName = listerUser?.name || 'Property Host';

    const summaryBody =
      input.bookingStatus === 'requested'
        ? `Short-stay booking requested for ${input.checkIn} to ${input.checkOut} (${input.nights} night${input.nights === 1 ? '' : 's'}, ${input.guests} guest${input.guests === 1 ? '' : 's'}) — Estimated total KES ${input.total.toLocaleString('en-KE')}.${input.specialRequests ? ` Request: ${input.specialRequests}` : ''}`
        : input.bookingStatus === 'accepted'
          ? `Short-stay booking accepted for ${input.checkIn} to ${input.checkOut}.${input.hostMessage ? ` Host note: ${input.hostMessage}` : ''}`
          : input.bookingStatus === 'declined'
            ? `Short-stay booking declined for ${input.checkIn} to ${input.checkOut}.${input.hostMessage ? ` Host note: ${input.hostMessage}` : ''}`
            : input.bookingStatus === 'cancelled'
              ? `Short-stay booking cancelled for ${input.checkIn} to ${input.checkOut}.${input.cancelReason ? ` Reason: ${input.cancelReason}` : ''}`
              : `Short-stay booking completed for ${input.checkIn} to ${input.checkOut}.`;

    const now = new Date();
    if (!conv) {
      const lead = await this.leads.createFromChat({
        listingId,
        listingTitle: input.listing.title,
        listerId,
        seekerId: guestObjectId,
        seekerName,
        seekerEmail: input.guestEmail || seekerUser?.email,
        seekerPhone: input.guestPhone || seekerUser?.phone,
        message: summaryBody,
      });

      conv = await this.conversations.create({
        listingId,
        leadId: lead._id,
        seekerId: guestObjectId,
        listerId,
        seekerName,
        listerName,
        listingSnapshot: {
          title: input.listing.title,
          slug: input.listing.slug,
          price: input.listing.price,
          pricePeriod: input.listing.pricePeriod,
          transactionType: input.listing.transactionType,
          category: input.listing.category,
          estate: input.listing.location?.estate,
          town: input.listing.location?.town ?? 'Eldoret',
          thumbnailUrl: input.listing.images?.[0]?.url,
        },
        status: 'open',
        lastMessagePreview: previewText(summaryBody),
        lastMessageAt: now,
        lastSenderId: guestObjectId,
        seekerUnreadCount: 0,
        listerUnreadCount: 1,
        contactSharedByLister: false,
      });
      await this.leads.linkConversation(lead._id, conv._id);
    } else {
      conv.lastMessagePreview = previewText(summaryBody);
      conv.lastMessageAt = now;
      if (input.actorRole === 'seeker') {
        conv.lastSenderId = guestObjectId;
        conv.listerUnreadCount = (conv.listerUnreadCount ?? 0) + 1;
        await this.leads.touchActivity(conv.leadId, now);
      } else if (input.actorRole === 'lister') {
        conv.lastSenderId = listerId;
        conv.seekerUnreadCount = (conv.seekerUnreadCount ?? 0) + 1;
        const replySync = await this.leads.recordListerReply(conv.leadId, now);
        if (!conv.firstResponseAt && replySync.firstResponseAt) conv.firstResponseAt = replySync.firstResponseAt;
      } else {
        conv.seekerUnreadCount = (conv.seekerUnreadCount ?? 0) + 1;
        conv.listerUnreadCount = (conv.listerUnreadCount ?? 0) + 1;
      }
      await conv.save();
    }

    const msg = await this.messages.create({
      conversationId: conv._id,
      senderId: input.actorRole === 'seeker' ? guestObjectId : input.actorRole === 'lister' ? listerId : undefined,
      senderRole: input.actorRole,
      type: 'system_event',
      body: summaryBody,
      metadata: {
        bookingId: input.bookingId,
        bookingStatus: input.bookingStatus,
        checkIn: input.checkIn,
        checkOut: input.checkOut,
        nights: input.nights,
        guests: input.guests,
        total: input.total,
      },
    });

    const msgDto = this.toMessageDto(msg.toObject());
    const recipientId = input.actorRole === 'seeker' ? String(listerId) : String(guestObjectId);
    const recipientRole = input.actorRole === 'seeker' ? 'lister' : 'seeker';
    const senderName = input.actorRole === 'seeker' ? seekerName : listerName;

    this.emitToUser(recipientId, 'chat.message', {
      conversationId: String(conv._id),
      message: msgDto,
    });
    if (input.actorRole === 'seeker') {
      this.emitToUser(String(guestObjectId), 'chat.message', {
        conversationId: String(conv._id),
        message: msgDto,
      });
    }
    await this.maybeNotifyPeerByEmail(conv, recipientId, recipientRole, senderName, summaryBody);

    return String(conv._id);
  }
}
