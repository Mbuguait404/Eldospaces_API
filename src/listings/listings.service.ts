import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import slugify from 'slugify';
import { Listing, ListingReport } from './listing.schema';
import { CreateListingDto, SearchListingsDto, UpdateListingDto } from './dto/listing.dto';
import { AuthUser } from '../common/decorators';
import { CATEGORY_TRANSACTIONS, STALE_AFTER_DAYS } from '../common/types/enums';
import { assertObjectId, escapeRegex, pageMeta } from '../common/dto';
import { randomToken } from '../common/crypto.util';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { APP_CONFIG, AppConfig } from '../config/configuration';

const LISTER_ROLES = ['owner', 'agent', 'admin', 'superadmin'];
const isAdmin = (u: AuthUser) => u.role === 'admin' || u.role === 'superadmin';
const DAY = 86_400_000;

export function isStale(l: { lastAvailabilityCheck?: Date }): boolean {
  return !l.lastAvailabilityCheck || Date.now() - new Date(l.lastAvailabilityCheck).getTime() > STALE_AFTER_DAYS * DAY;
}

/** Public DTO: explicit allow-list. exactAddress, moderation and counters-for-owners are never included. */
export function toPublicListing(l: any) {
  const lister = l.listerId && typeof l.listerId === 'object' && l.listerId.name ? l.listerId : undefined;
  return {
    id: String(l._id),
    slug: l.slug,
    title: l.title,
    description: l.description,
    category: l.category,
    transactionType: l.transactionType,
    price: l.price,
    currency: l.currency,
    pricePeriod: l.pricePeriod,
    deposit: l.deposit,
    bedrooms: l.bedrooms,
    bathrooms: l.bathrooms,
    rooms: l.rooms,
    sizeSqm: l.sizeSqm,
    landSizeAcres: l.landSizeAcres,
    furnishing: l.furnishing,
    amenities: l.amenities,
    features: l.features,
    location: l.location,
    images: l.images,
    status: l.status,
    featured: l.featured,
    isPropertyVerified: l.isPropertyVerified,
    verificationStatus: l.verificationStatus,
    lister: lister ? { id: String(lister._id), name: lister.name, isVerified: !!lister.isVerified, role: lister.role } : { id: String(l.listerId) },
    shortStay: l.shortStay,
    commercial: l.commercial,
    lastAvailabilityCheck: l.lastAvailabilityCheck,
    isStale: isStale(l),
    viewsCount: l.viewsCount,
    publishedAt: l.publishedAt,
    createdAt: l.createdAt,
    updatedAt: l.updatedAt,
  };
}

/** Owner/admin view: public fields plus private ones. */
export function toManagedListing(l: any) {
  return { ...toPublicListing(l), exactAddress: l.exactAddress, moderationStatus: l.moderationStatus, inquiriesCount: l.inquiriesCount, reportsCount: l.reportsCount };
}

@Injectable()
export class ListingsService {
  constructor(
    @InjectModel(Listing.name) private model: Model<Listing>,
    @InjectModel(ListingReport.name) private reports: Model<ListingReport>,
    private audit: AuditLogsService,
    @Inject(APP_CONFIG) private cfg: AppConfig,
  ) {}

  // ---------- validation ----------
  private validateBusiness(l: Record<string, any>) {
    if (!CATEGORY_TRANSACTIONS[l.category as keyof typeof CATEGORY_TRANSACTIONS]?.includes(l.transactionType))
      throw new BadRequestException(`A ${l.category} cannot be listed for ${l.transactionType}`);
    if (l.category === 'land' && (l.bedrooms || l.bathrooms)) throw new BadRequestException('Land listings cannot have bedrooms or bathrooms');
    if (l.transactionType === 'short_stay') {
      if (!l.shortStay?.maxGuests) throw new BadRequestException('Short-stay listings require shortStay.maxGuests');
      if (l.pricePeriod !== 'night') throw new BadRequestException('Short-stay listings must be priced per night');
    } else {
      if (l.shortStay) throw new BadRequestException('shortStay details only apply to short-stay listings');
      if (l.transactionType === 'rent' && !['month', 'year'].includes(l.pricePeriod)) throw new BadRequestException('Rental listings must be priced per month or year');
      if (l.transactionType === 'sale' && l.pricePeriod !== 'total') throw new BadRequestException('Sale listings must use pricePeriod "total"');
    }
  }

  /** Listing images must come from our own storage, so listers can't hotlink arbitrary or tracking URLs. */
  private assertImageUrls(images?: Array<{ url: string }>) {
    if (!images?.length) return;
    const cloud = this.cfg.cloudinary.cloudName;
    const cloudRe = cloud ? new RegExp(`^https://res\\.cloudinary\\.com/${escapeRegex(cloud)}/image/upload/[\\w./~%-]+$`) : undefined;
    const localRe = this.cfg.isProd ? undefined : new RegExp(`^/${escapeRegex(this.cfg.apiPrefix)}/uploads/public/[A-Za-z0-9_-]+\\.(jpg|png|webp)$`);
    if (images.some((i) => !(cloudRe?.test(i.url) || localRe?.test(i.url))))
      throw new BadRequestException('Images must be uploaded through /uploads/listing-image');
  }

  private async makeSlug(title: string): Promise<string> {
    const base = slugify(title, { lower: true, strict: true }).slice(0, 60) || 'listing';
    return `${base}-${randomToken(4).toLowerCase().replace(/[^a-z0-9]/g, 'x')}`;
  }

  private assertCanManage(user: AuthUser, l: { listerId: Types.ObjectId }) {
    if (String(l.listerId) !== user.id && !isAdmin(user)) throw new ForbiddenException('You do not own this listing');
  }

  private async load(id: string, withAddress = false) {
    assertObjectId(id);
    const q = this.model.findById(id);
    if (withAddress) q.select('+exactAddress');
    const l = await q;
    if (!l) throw new NotFoundException('Listing not found');
    return l;
  }

  // ---------- lister actions ----------
  async create(user: AuthUser, dto: CreateListingDto) {
    if (!LISTER_ROLES.includes(user.role)) throw new ForbiddenException('Activate an owner or agent account to create listings');
    this.validateBusiness(dto);
    this.assertImageUrls(dto.images);
    for (let i = 0; i < 3; i++) {
      try {
        const doc = await this.model.create({
          ...dto,
          location: { county: 'Uasin Gishu', ...dto.location },
          slug: await this.makeSlug(dto.title),
          listerId: new Types.ObjectId(user.id),
          status: 'draft', moderationStatus: 'pending', verificationStatus: 'not_submitted',
          isPropertyVerified: false, featured: false, lastAvailabilityCheck: new Date(),
        });
        return toManagedListing(doc.toObject());
      } catch (e: any) {
        if (e?.code !== 11000 || i === 2) throw e;
      }
    }
  }

  async update(user: AuthUser, id: string, dto: UpdateListingDto, requestId?: string) {
    const l = await this.load(id, true);
    this.assertCanManage(user, l);
    const merged = { ...l.toObject(), ...dto, location: { ...l.location, ...(dto.location ?? {}) } };
    this.validateBusiness(merged);
    this.assertImageUrls(dto.images);
    l.set({ ...dto, ...(dto.location ? { location: merged.location } : {}) });
    await l.save();
    if (isAdmin(user) && String(l.listerId) !== user.id) await this.audit.record(user, 'listing.admin_edit', 'listing', id, { fields: Object.keys(dto) }, requestId);
    return toManagedListing(l.toObject());
  }

  async publish(user: AuthUser, id: string) {
    const l = await this.load(id);
    this.assertCanManage(user, l);
    if (l.status !== 'draft') throw new ConflictException('Only drafts can be published');
    l.status = 'available';
    l.publishedAt = new Date();
    l.lastAvailabilityCheck = new Date();
    // Product policy (configurable): approval gate off by default.
    l.moderationStatus = this.cfg.listingRequiresApproval ? 'pending' : 'approved';
    await l.save();
    return toManagedListing(l.toObject());
  }

  async setStatus(user: AuthUser, id: string, status: string) {
    const l = await this.load(id);
    this.assertCanManage(user, l);
    if (l.status === 'draft') throw new ConflictException('Publish the draft first');
    l.status = status as any;
    if (status === 'available') l.lastAvailabilityCheck = new Date();
    await l.save();
    return toManagedListing(l.toObject());
  }

  async reconfirm(user: AuthUser, id: string) {
    const l = await this.load(id);
    this.assertCanManage(user, l);
    if (l.status === 'draft') throw new ConflictException('Drafts cannot be reconfirmed');
    l.lastAvailabilityCheck = new Date();
    await l.save();
    return { id, lastAvailabilityCheck: l.lastAvailabilityCheck, isStale: false };
  }

  /** Drafts are deleted; published listings are archived (made unavailable) so leads/bookings keep their reference. */
  async remove(user: AuthUser, id: string) {
    const l = await this.load(id);
    this.assertCanManage(user, l);
    if (l.status === 'draft') { await l.deleteOne(); return { deleted: true, archived: false }; }
    l.status = 'unavailable';
    await l.save();
    return { deleted: false, archived: true };
  }

  async mine(user: AuthUser, q: { page: number; limit: number; status?: string }) {
    const filter: Record<string, unknown> = { listerId: new Types.ObjectId(user.id) };
    if (q.status) filter.status = q.status;
    const [items, total] = await Promise.all([
      this.model.find(filter).select('+exactAddress').sort({ updatedAt: -1 }).skip((q.page - 1) * q.limit).limit(q.limit).lean(),
      this.model.countDocuments(filter),
    ]);
    return { items: items.map(toManagedListing), meta: pageMeta(total, q.page, q.limit) };
  }

  async getManaged(user: AuthUser, id: string, requestId?: string) {
    const l = await this.load(id, true);
    this.assertCanManage(user, l);
    if (String(l.listerId) !== user.id) await this.audit.record(user, 'listing.address_view', 'listing', id, undefined, requestId);
    return toManagedListing(l.toObject());
  }

  // ---------- public ----------
  async search(q: SearchListingsDto) {
    const page = q.page ?? 1, limit = q.limit ?? 20;
    const filter: Record<string, any> = { status: 'available', moderationStatus: 'approved' };
    const exact = (v: string) => new RegExp(`^${escapeRegex(v)}$`, 'i');
    if (q.county) filter['location.county'] = exact(q.county);
    if (q.town) filter['location.town'] = exact(q.town);
    if (q.estate) filter['location.estate'] = exact(q.estate);
    if (q.transactionType) filter.transactionType = q.transactionType;
    if (q.category) filter.category = q.category;
    if (q.minPrice !== undefined || q.maxPrice !== undefined) {
      filter.price = {};
      if (q.minPrice !== undefined) filter.price.$gte = q.minPrice;
      if (q.maxPrice !== undefined) filter.price.$lte = q.maxPrice;
    }
    if (q.bedrooms !== undefined) filter.bedrooms = { $gte: q.bedrooms };
    if (q.bathrooms !== undefined) filter.bathrooms = { $gte: q.bathrooms };
    if (q.furnishing) filter.furnishing = q.furnishing;
    if (q.verified) filter.isPropertyVerified = true;
    if (q.guests) filter['shortStay.maxGuests'] = { $gte: q.guests };

    let sort: Record<string, any>;
    let projection: Record<string, any> | undefined;
    if (q.q) {
      filter.$text = { $search: q.q };
      projection = { score: { $meta: 'textScore' } };
    }
    switch (q.sort) {
      case 'newest': sort = { featured: -1, publishedAt: -1, _id: -1 }; break;
      case 'price_asc': sort = { featured: -1, price: 1, _id: 1 }; break;
      case 'price_desc': sort = { featured: -1, price: -1, _id: 1 }; break;
      default: sort = q.q ? { featured: -1, score: { $meta: 'textScore' } } : { featured: -1, publishedAt: -1, _id: -1 };
    }
    const find = this.model.find(filter, projection).sort(sort as any).skip((page - 1) * limit).limit(limit).populate('listerId', 'name isVerified role');
    const [items, total] = await Promise.all([find.lean(), this.model.countDocuments(filter)]);
    return { items: items.map(toPublicListing), meta: pageMeta(total, page, limit) };
  }

  async getPublic(idOrSlug: string, viewer?: AuthUser) {
    const byId = /^[a-f\d]{24}$/i.test(idOrSlug);
    const l = await this.model.findOne(byId ? { _id: idOrSlug } : { slug: idOrSlug }).populate('listerId', 'name isVerified role').lean();
    const visible = l && ['available', 'rented', 'sold'].includes(l.status) && l.moderationStatus === 'approved';
    const isOwner = l && viewer && String((l.listerId as any)?._id ?? l.listerId) === viewer.id;
    if (!l || (!visible && !isOwner && !(viewer && isAdmin(viewer)))) throw new NotFoundException('Listing not found');
    if (!isOwner) await this.model.updateOne({ _id: l._id }, { $inc: { viewsCount: 1 } });
    return toPublicListing(l);
  }

  async findEligibleForEnquiry(id: string) {
    assertObjectId(id, 'listingId');
    const l = await this.model.findOne({ _id: id, status: 'available', moderationStatus: 'approved' }).lean();
    if (!l) throw new NotFoundException('Listing not found or not accepting enquiries');
    return l;
  }
  async findForBooking(id: string) {
    assertObjectId(id, 'listingId');
    const l = await this.model.findOne({ _id: id, status: 'available', moderationStatus: 'approved', transactionType: 'short_stay' }).lean();
    if (!l) throw new NotFoundException('Short-stay listing not found or unavailable');
    return l;
  }
  async incrementInquiries(id: string) { await this.model.updateOne({ _id: id }, { $inc: { inquiriesCount: 1 } }); }
  async ownerOf(id: string): Promise<string | null> {
    const l = await this.model.findById(id).select('listerId').lean();
    return l ? String(l.listerId) : null;
  }
  async findByIdRaw(id: string) {
    return this.model.findById(id).lean();
  }

  async report(user: AuthUser | undefined, id: string, dto: { reason: string; details?: string }) {
    assertObjectId(id);
    const l = await this.model.findOne({ _id: id, moderationStatus: 'approved' }).select('_id').lean();
    if (!l) throw new NotFoundException('Listing not found');
    await this.reports.create({ listingId: l._id, reporterId: user ? new Types.ObjectId(user.id) : undefined, reason: dto.reason, details: dto.details });
    await this.model.updateOne({ _id: id }, { $inc: { reportsCount: 1 } });
    return { message: 'Report received. Thank you.' };
  }

  // ---------- admin ----------
  async adminList(q: { page: number; limit: number; status?: string; moderationStatus?: string; search?: string }) {
    const filter: Record<string, unknown> = {};
    if (q.status) filter.status = q.status;
    if (q.moderationStatus) filter.moderationStatus = q.moderationStatus;
    if (q.search) filter.title = new RegExp(escapeRegex(q.search), 'i');
    const [items, total] = await Promise.all([
      this.model.find(filter).sort({ createdAt: -1 }).skip((q.page - 1) * q.limit).limit(q.limit).lean(),
      this.model.countDocuments(filter),
    ]);
    return { items: items.map(toManagedListing), meta: pageMeta(total, q.page, q.limit) };
  }

  async moderate(actor: AuthUser, id: string, moderationStatus: 'approved' | 'rejected' | 'suspended', reason: string | undefined, requestId?: string) {
    const l = await this.load(id);
    const before = l.moderationStatus;
    l.moderationStatus = moderationStatus;
    await l.save();
    await this.audit.record(actor, 'listing.moderate', 'listing', id, { from: before, to: moderationStatus, reason }, requestId);
    return toManagedListing(l.toObject());
  }

  async setFeatured(actor: AuthUser, id: string, featured: boolean, requestId?: string) {
    const l = await this.load(id);
    l.featured = featured;
    await l.save();
    await this.audit.record(actor, 'listing.feature', 'listing', id, { featured }, requestId);
    return toManagedListing(l.toObject());
  }

  /** Called only by the verification review flow. */
  async applyVerification(id: string, status: string, verified: boolean) {
    await this.model.updateOne({ _id: id }, { verificationStatus: status, isPropertyVerified: verified });
  }
  async markVerificationPending(id: string) { await this.model.updateOne({ _id: id }, { verificationStatus: 'pending_review' }); }

  async adminReports(q: { page: number; limit: number; status?: string }) {
    const filter: Record<string, unknown> = { status: q.status ?? 'open' };
    const [items, total] = await Promise.all([
      this.reports.find(filter).sort({ createdAt: -1 }).skip((q.page - 1) * q.limit).limit(q.limit).lean(),
      this.reports.countDocuments(filter),
    ]);
    return { items, meta: pageMeta(total, q.page, q.limit) };
  }
  async resolveReport(actor: AuthUser, reportId: string, status: 'resolved' | 'dismissed', requestId?: string) {
    assertObjectId(reportId);
    const r = await this.reports.findByIdAndUpdate(reportId, { status, resolvedBy: actor.id }, { new: true }).lean();
    if (!r) throw new NotFoundException('Report not found');
    await this.audit.record(actor, 'listing.report_resolve', 'listing_report', reportId, { status }, requestId);
    return r;
  }

  async counts() {
    const [total, available, pendingModeration, openReports, stale] = await Promise.all([
      this.model.countDocuments({}),
      this.model.countDocuments({ status: 'available', moderationStatus: 'approved' }),
      this.model.countDocuments({ status: 'available', moderationStatus: 'pending' }),
      this.reports.countDocuments({ status: 'open' }),
      this.model.countDocuments({ status: 'available', lastAvailabilityCheck: { $lt: new Date(Date.now() - STALE_AFTER_DAYS * DAY) } }),
    ]);
    return { total, available, pendingModeration, openReports, stale };
  }
}
