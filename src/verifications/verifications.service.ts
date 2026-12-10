import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException, PayloadTooLargeException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Verification } from './verification.schema';
import { PrivateStorageService } from '../uploads/private-storage.service';
import { DOC_MIMES, detectFileType } from '../uploads/file-type.util';
import { ListingsService } from '../listings/listings.service';
import { UsersService } from '../users/users.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { AuthUser } from '../common/decorators';
import { assertObjectId, pageMeta } from '../common/dto';
import { VerificationType } from '../common/types/enums';
import { APP_CONFIG, AppConfig } from '../config/configuration';

/** Proposed default; confirm with counsel against the Data Protection Act 2019 before launch. */
export const DOCUMENT_RETENTION_DAYS = 90;
const MAX_DOCS = 5;

@Injectable()
export class VerificationsService {
  constructor(
    @InjectModel(Verification.name) private model: Model<Verification>,
    private storage: PrivateStorageService,
    private listings: ListingsService,
    private users: UsersService,
    private audit: AuditLogsService,
    @Inject(APP_CONFIG) private cfg: AppConfig,
  ) {}

  /** Submitter's view: no storage ids, no internal notes. */
  toOwnerDto(v: any) {
    return {
      id: String(v._id), type: v.type, listingId: v.listingId ? String(v.listingId) : undefined, status: v.status,
      documents: (v.documents ?? []).map((d: any) => ({ id: String(d._id), originalName: d.originalName, mime: d.mime, size: d.size })),
      submitterNote: v.submitterNote, reviewMessage: v.reviewMessage, submittedAt: v.submittedAt, reviewedAt: v.reviewedAt,
    };
  }
  toAdminDto(v: any) { return { ...this.toOwnerDto(v), userId: String(v.userId), reviewedBy: v.reviewedBy, internalNotes: v.internalNotes, documentsPurgeAfter: v.documentsPurgeAfter }; }

  private async storeFiles(user: AuthUser, files: Express.Multer.File[]) {
    if (!files?.length) throw new BadRequestException('At least one document is required');
    if (files.length > MAX_DOCS) throw new BadRequestException(`At most ${MAX_DOCS} documents`);
    const saved: any[] = [];
    try {
      for (const f of files) {
        if (f.size > this.cfg.upload.maxDocBytes) throw new PayloadTooLargeException('A document is too large');
        const t = detectFileType(f.buffer);
        if (!t || !DOC_MIMES.includes(t.mime)) throw new BadRequestException('Documents must be PDF, JPEG, PNG or WebP');
        const storageId = await this.storage.save(f.buffer, { ownerId: user.id, mime: t.mime, originalName: (f.originalname || 'document').replace(/[^\w.\- ]/g, '_') });
        saved.push({ storageId, mime: t.mime, size: f.size, originalName: (f.originalname || 'document').replace(/[^\w.\- ]/g, '_').slice(0, 120), uploadedAt: new Date() });
      }
    } catch (e) {
      await Promise.all(saved.map((s) => this.storage.delete(s.storageId))); // no orphaned sensitive files
      throw e;
    }
    return saved;
  }

  async submit(user: AuthUser, dto: { type: VerificationType; listingId?: string; note?: string }, files: Express.Multer.File[]) {
    if (dto.type === 'property_ownership') {
      if (!dto.listingId) throw new BadRequestException('listingId is required for property ownership verification');
      assertObjectId(dto.listingId, 'listingId');
      if ((await this.listings.ownerOf(dto.listingId)) !== user.id) throw new ForbiddenException('You do not own this listing');
    } else if (dto.listingId) throw new BadRequestException('listingId only applies to property ownership verification');
    if (dto.type === 'agent_credentials' && user.role !== 'agent') throw new ForbiddenException('Only agent accounts can submit agent credentials');

    const dup = await this.model.exists({ userId: new Types.ObjectId(user.id), type: dto.type, listingId: dto.listingId ? new Types.ObjectId(dto.listingId) : undefined, status: 'pending_review' });
    if (dup) throw new ConflictException('A submission of this kind is already awaiting review');
    const documents = await this.storeFiles(user, files);
    const v = await this.model.create({ userId: new Types.ObjectId(user.id), type: dto.type, listingId: dto.listingId ? new Types.ObjectId(dto.listingId) : undefined, documents, submitterNote: dto.note, status: 'pending_review', submittedAt: new Date() });
    if (dto.listingId) await this.listings.markVerificationPending(dto.listingId);
    return this.toOwnerDto(v.toObject());
  }

  async resubmit(user: AuthUser, id: string, files: Express.Multer.File[], note?: string) {
    assertObjectId(id);
    const v = await this.model.findOne({ _id: id, userId: new Types.ObjectId(user.id) });
    if (!v) throw new NotFoundException('Submission not found');
    if (v.status !== 'resubmission_required') throw new ConflictException('This submission is not awaiting resubmission');
    const documents = await this.storeFiles(user, files);
    await Promise.all(v.documents.map((d: any) => this.storage.delete(d.storageId)));
    v.set({ documents, status: 'pending_review', submittedAt: new Date(), submitterNote: note ?? v.submitterNote, reviewMessage: undefined, documentsPurgeAfter: undefined });
    await v.save();
    if (v.listingId) await this.listings.markVerificationPending(String(v.listingId));
    return this.toOwnerDto(v.toObject());
  }

  async mine(user: AuthUser) {
    const items = await this.model.find({ userId: new Types.ObjectId(user.id) }).sort({ createdAt: -1 }).limit(100).lean();
    return { items: items.map((v) => this.toOwnerDto(v)) };
  }

  // ---------- admin ----------
  async adminList(q: { page: number; limit: number; status?: string; type?: string }) {
    const filter: Record<string, unknown> = { status: q.status ?? 'pending_review' };
    if (q.type) filter.type = q.type;
    const [items, total] = await Promise.all([
      this.model.find(filter).sort({ submittedAt: 1 }).skip((q.page - 1) * q.limit).limit(q.limit).lean(),
      this.model.countDocuments(filter),
    ]);
    return { items: items.map((v) => this.toAdminDto(v)), meta: pageMeta(total, q.page, q.limit) };
  }
  async adminGet(id: string) {
    assertObjectId(id);
    const v = await this.model.findById(id).lean();
    if (!v) throw new NotFoundException('Submission not found');
    return this.toAdminDto(v);
  }

  async review(actor: AuthUser, id: string, dto: { decision: 'approve' | 'reject' | 'request_resubmission'; message?: string; internalNotes?: string }, requestId?: string) {
    assertObjectId(id);
    const v = await this.model.findById(id);
    if (!v) throw new NotFoundException('Submission not found');
    if (v.status !== 'pending_review') throw new ConflictException(`This submission is already ${v.status}`);
    if (String(v.userId) === actor.id) throw new ForbiddenException('You cannot review your own submission');
    const status = dto.decision === 'approve' ? 'verified' : dto.decision === 'reject' ? 'rejected' : 'resubmission_required';
    const now = new Date();
    v.set({ status, reviewedAt: now, reviewedBy: actor.id, reviewMessage: dto.message, internalNotes: dto.internalNotes });
    if (status !== 'resubmission_required') v.documentsPurgeAfter = new Date(now.getTime() + DOCUMENT_RETENTION_DAYS * 86_400_000);
    await v.save();

    // Badges are set only here, after an authorised review.
    if (v.type === 'property_ownership' && v.listingId) await this.listings.applyVerification(String(v.listingId), status, status === 'verified');
    else if (status === 'verified') await this.users.setVerified(String(v.userId), true);

    await this.audit.record(actor, `verification.${dto.decision}`, 'verification', id, { type: v.type, subjectUserId: String(v.userId), listingId: v.listingId ? String(v.listingId) : undefined }, requestId);
    return this.toAdminDto(v.toObject());
  }

  /** Streams a document to an admin or the submitter. Every admin access is audited. */
  async openDocument(user: AuthUser, id: string, docId: string, requestId?: string) {
    assertObjectId(id); assertObjectId(docId, 'docId');
    const v = await this.model.findById(id).lean();
    if (!v) throw new NotFoundException('Submission not found');
    const isOwner = String(v.userId) === user.id;
    const isAdmin = user.role === 'admin' || user.role === 'superadmin';
    if (!isOwner && !isAdmin) throw new NotFoundException('Submission not found');
    const doc: any = v.documents.find((d: any) => String(d._id) === docId);
    if (!doc) throw new NotFoundException('Document not found');
    if (!isOwner) await this.audit.record(user, 'verification.document_view', 'verification', id, { docId }, requestId);
    return this.storage.open(doc.storageId);
  }

  /** Deletes documents whose retention window has elapsed. Run by a superadmin or an external scheduler. */
  async purgeExpired(actor: AuthUser, requestId?: string) {
    const due = await this.model.find({ documentsPurgeAfter: { $lte: new Date() }, 'documents.0': { $exists: true } });
    let files = 0;
    for (const v of due) {
      for (const d of v.documents as any[]) { await this.storage.delete(d.storageId); files++; }
      v.set({ documents: [], documentsPurgeAfter: undefined });
      await v.save();
    }
    await this.audit.record(actor, 'verification.purge', 'verification', undefined, { submissions: due.length, files }, requestId);
    return { submissions: due.length, files };
  }

  async counts() { return { pending: await this.model.countDocuments({ status: 'pending_review' }) }; }
}
