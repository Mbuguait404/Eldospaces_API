import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Booking, BookingNight } from './booking.schema';
import { ListingsService } from '../listings/listings.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { ChatService } from '../chat/chat.service';
import { AuthUser } from '../common/decorators';
import { assertObjectId, pageMeta } from '../common/dto';
import { BookingStatus } from '../common/types/enums';

const DAY = 86_400_000;
const MAX_NIGHTS = 90;
const isAdmin = (u: AuthUser) => u.role === 'admin' || u.role === 'superadmin';

/** Allowed booking state machine. */
export const BOOKING_TRANSITIONS: Record<BookingStatus, BookingStatus[]> = {
  requested: ['accepted', 'declined', 'cancelled'],
  accepted: ['cancelled', 'completed'],
  declined: [], cancelled: [], completed: [],
};

export function parseDay(s: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new BadRequestException('Dates must be YYYY-MM-DD');
  const d = new Date(`${s}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) throw new BadRequestException('Invalid date');
  return d;
}
/** Today's calendar date in Kenya (UTC+3), as UTC midnight. */
export function todayKenya(): Date {
  return new Date(new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10) + 'T00:00:00.000Z');
}

@Injectable()
export class BookingsService {
  constructor(
    @InjectModel(Booking.name) private model: Model<Booking>,
    @InjectModel(BookingNight.name) private nights: Model<BookingNight>,
    private listings: ListingsService,
    private audit: AuditLogsService,
    private chat: ChatService,
  ) {}

  toDto(b: any) {
    return {
      id: String(b._id), listingId: String(b.listingId), listingTitle: b.listingTitle,
      conversationId: b.conversationId ? String(b.conversationId) : undefined,
      guestName: b.guestName,
      guestEmail: b.guestEmail, guestPhone: b.guestPhone, guests: b.guests,
      checkIn: b.checkIn.toISOString().slice(0, 10), checkOut: b.checkOut.toISOString().slice(0, 10),
      nights: b.nights, nightlyRate: b.nightlyRate, cleaningFee: b.cleaningFee, total: b.total, currency: b.currency,
      specialRequests: b.specialRequests, status: b.status, hostMessage: b.hostMessage, cancelReason: b.cancelReason,
      paymentStatus: b.paymentStatus, createdAt: b.createdAt, updatedAt: b.updatedAt,
    };
  }

  async create(user: AuthUser, dto: { listingId: string; checkIn: string; checkOut: string; guests: number; name?: string; email?: string; phone?: string; specialRequests?: string }) {
    const listing: any = await this.listings.findForBooking(dto.listingId);
    if (String(listing.listerId) === user.id) throw new BadRequestException('You cannot book your own listing');
    const checkIn = parseDay(dto.checkIn), checkOut = parseDay(dto.checkOut);
    if (checkOut <= checkIn) throw new BadRequestException('Check-out must be after check-in');
    if (checkIn < todayKenya()) throw new BadRequestException('Check-in cannot be in the past');
    const nights = Math.round((checkOut.getTime() - checkIn.getTime()) / DAY);
    const ss = listing.shortStay ?? {};
    if (nights > MAX_NIGHTS) throw new BadRequestException(`Stays are limited to ${MAX_NIGHTS} nights`);
    if (nights < (ss.minNights ?? 1)) throw new BadRequestException(`Minimum stay is ${ss.minNights} night(s)`);
    if (dto.guests > (ss.maxGuests ?? 1)) throw new BadRequestException(`This property sleeps at most ${ss.maxGuests} guests`);
    if (await this.hasAcceptedConflict(listing._id, checkIn, checkOut)) throw new ConflictException('Those dates are not available');

    // Server-side pricing only: nothing price-related is read from the client.
    const nightlyRate = listing.price, cleaningFee = ss.cleaningFee ?? 0;
    const b = await this.model.create({
      listingId: listing._id, listingTitle: listing.title, hostId: listing.listerId, guestId: new Types.ObjectId(user.id),
      guestName: dto.name ?? user.name, guestEmail: dto.email ?? user.email, guestPhone: dto.phone,
      guests: dto.guests, checkIn, checkOut, nights, nightlyRate, cleaningFee, total: nightlyRate * nights + cleaningFee,
      currency: listing.currency ?? 'KES', specialRequests: dto.specialRequests, status: 'requested',
    });
    const conversationId = await this.chat.syncBookingEvent({
      listing,
      guestId: user.id,
      guestName: b.guestName,
      guestEmail: b.guestEmail,
      guestPhone: b.guestPhone,
      bookingId: String(b._id),
      bookingStatus: 'requested',
      checkIn: dto.checkIn,
      checkOut: dto.checkOut,
      nights,
      guests: dto.guests,
      total: b.total,
      specialRequests: dto.specialRequests,
      actorRole: 'seeker',
    });
    b.conversationId = new Types.ObjectId(conversationId);
    await b.save();
    return this.toDto(b.toObject());
  }

  private async hasAcceptedConflict(listingId: Types.ObjectId, checkIn: Date, checkOut: Date) {
    return !!(await this.nights.exists({ listingId, night: { $gte: checkIn, $lt: checkOut } }));
  }

  private async load(id: string) {
    assertObjectId(id);
    const b = await this.model.findById(id);
    if (!b) throw new NotFoundException('Booking not found');
    return b;
  }
  private canView(u: AuthUser, b: Booking) { return isAdmin(u) || String(b.guestId) === u.id || String(b.hostId) === u.id; }

  async get(user: AuthUser, id: string) {
    const b = await this.load(id);
    if (!this.canView(user, b)) throw new NotFoundException('Booking not found'); // don't reveal existence
    return this.toDto(b.toObject());
  }

  private async page(filter: Record<string, unknown>, q: { page: number; limit: number }) {
    const [items, total] = await Promise.all([
      this.model.find(filter).sort({ createdAt: -1 }).skip((q.page - 1) * q.limit).limit(q.limit).lean(),
      this.model.countDocuments(filter),
    ]);
    return { items: items.map((b) => this.toDto(b)), meta: pageMeta(total, q.page, q.limit) };
  }
  my(user: AuthUser, q: { page: number; limit: number; status?: string }) { return this.page({ guestId: new Types.ObjectId(user.id), ...(q.status ? { status: q.status } : {}) }, q); }
  host(user: AuthUser, q: { page: number; limit: number; status?: string }) { return this.page({ hostId: new Types.ObjectId(user.id), ...(q.status ? { status: q.status } : {}) }, q); }
  adminList(q: { page: number; limit: number; status?: string }) { return this.page(q.status ? { status: q.status } : {}, q); }

  private async transition(b: any, to: BookingStatus, set: Record<string, unknown>) {
    if (!BOOKING_TRANSITIONS[b.status as BookingStatus].includes(to)) throw new ConflictException(`Cannot change a ${b.status} booking to ${to}`);
    const res = await this.model.findOneAndUpdate({ _id: b._id, status: b.status }, { status: to, ...set }, { new: true });
    if (!res) throw new ConflictException('Booking was changed by someone else; reload and retry');
    return res;
  }

  async respond(user: AuthUser, id: string, decision: 'accept' | 'decline', message: string | undefined, requestId?: string) {
    const b = await this.load(id);
    if (String(b.hostId) !== user.id && !isAdmin(user)) throw new ForbiddenException('Only the host can respond');
    if (b.status !== 'requested') throw new ConflictException(`Cannot respond to a ${b.status} booking`);
    if (decision === 'decline') {
      const r = await this.transition(b, 'declined', { hostMessage: message, respondedAt: new Date() });
      await this.audit.record(user, 'booking.decline', 'booking', id, undefined, requestId);
      const listing = await this.listings.findByIdRaw(String(b.listingId));
      if (listing) {
        await this.chat.syncBookingEvent({
          listing,
          guestId: String(b.guestId),
          guestName: b.guestName,
          bookingId: id,
          bookingStatus: 'declined',
          checkIn: b.checkIn.toISOString().slice(0, 10),
          checkOut: b.checkOut.toISOString().slice(0, 10),
          nights: b.nights,
          guests: b.guests,
          total: b.total,
          hostMessage: message,
          actorRole: 'lister',
        });
      }
      return this.toDto(r.toObject());
    }
    if (b.checkIn < todayKenya()) throw new ConflictException('This request has already passed its check-in date');
    // Reserve every night atomically via the unique (listingId, night) index.
    const docs: Array<{ listingId: Types.ObjectId; night: Date; bookingId: Types.ObjectId }> = [];
    for (let i = 0; i < b.nights; i++) docs.push({ listingId: b.listingId, night: new Date(b.checkIn.getTime() + i * DAY), bookingId: b._id });
    try {
      await this.nights.insertMany(docs, { ordered: true });
    } catch (e: any) {
      await this.nights.deleteMany({ bookingId: b._id });
      if (e?.code === 11000 || e?.writeErrors || e?.cause?.code === 11000) throw new ConflictException('Those dates were just taken by another accepted booking');
      throw e;
    }
    try {
      const r = await this.transition(b, 'accepted', { hostMessage: message, respondedAt: new Date() });
      await this.audit.record(user, 'booking.accept', 'booking', id, undefined, requestId);
      const listing = await this.listings.findByIdRaw(String(b.listingId));
      if (listing) {
        await this.chat.syncBookingEvent({
          listing,
          guestId: String(b.guestId),
          guestName: b.guestName,
          bookingId: id,
          bookingStatus: 'accepted',
          checkIn: b.checkIn.toISOString().slice(0, 10),
          checkOut: b.checkOut.toISOString().slice(0, 10),
          nights: b.nights,
          guests: b.guests,
          total: b.total,
          hostMessage: message,
          actorRole: 'lister',
        });
      }
      return this.toDto(r.toObject());
    } catch (e) {
      await this.nights.deleteMany({ bookingId: b._id });
      throw e;
    }
  }

  async cancel(user: AuthUser, id: string, reason: string | undefined, requestId?: string) {
    const b = await this.load(id);
    if (!this.canView(user, b)) throw new NotFoundException('Booking not found');
    const r = await this.transition(b, 'cancelled', { cancelledBy: new Types.ObjectId(user.id), cancelReason: reason });
    await this.nights.deleteMany({ bookingId: b._id }); // free the dates
    await this.audit.record(user, 'booking.cancel', 'booking', id, { by: user.id === String(b.guestId) ? 'guest' : 'host_or_admin' }, requestId);
    const listing = await this.listings.findByIdRaw(String(b.listingId));
    if (listing) {
      await this.chat.syncBookingEvent({
        listing,
        guestId: String(b.guestId),
        guestName: b.guestName,
        bookingId: id,
        bookingStatus: 'cancelled',
        checkIn: b.checkIn.toISOString().slice(0, 10),
        checkOut: b.checkOut.toISOString().slice(0, 10),
        nights: b.nights,
        guests: b.guests,
        total: b.total,
        cancelReason: reason,
        actorRole: user.id === String(b.guestId) ? 'seeker' : 'lister',
      });
    }
    return this.toDto(r.toObject());
  }

  async complete(user: AuthUser, id: string, requestId?: string) {
    const b = await this.load(id);
    if (String(b.hostId) !== user.id && !isAdmin(user)) throw new ForbiddenException('Only the host can complete a booking');
    if (b.checkOut > todayKenya()) throw new ConflictException('A booking can only be completed on or after its check-out date');
    const r = await this.transition(b, 'completed', {});
    await this.audit.record(user, 'booking.complete', 'booking', id, undefined, requestId);
    return this.toDto(r.toObject());
  }

  /** Public availability: which nights are already taken (accepted bookings only). */
  async unavailableNights(listingId: string, from: string, to: string) {
    assertObjectId(listingId, 'listingId');
    const f = parseDay(from), t = parseDay(to);
    if (t <= f || (t.getTime() - f.getTime()) / DAY > 366) throw new BadRequestException('Invalid range');
    const rows = await this.nights.find({ listingId: new Types.ObjectId(listingId), night: { $gte: f, $lt: t } }).select('night').sort({ night: 1 }).lean();
    return { listingId, unavailable: rows.map((r) => r.night.toISOString().slice(0, 10)) };
  }

  async counts() {
    const [requested, accepted, total] = await Promise.all([this.model.countDocuments({ status: 'requested' }), this.model.countDocuments({ status: 'accepted' }), this.model.countDocuments({})]);
    return { total, requested, accepted };
  }
}
