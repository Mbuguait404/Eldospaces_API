import { Body, Controller, Get, HttpCode, Param, Post, Query, Req, Res, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { IsIn, IsMongoId, IsOptional, IsString, MaxLength } from 'class-validator';
import { memoryStorage } from 'multer';
import { VerificationsService } from './verifications.service';
import { AuthUser, CurrentUser, Roles } from '../common/decorators';
import { PaginationDto } from '../common/dto';
import { VERIFICATION_TYPES, VerificationType } from '../common/types/enums';

const MAX_DOC = parseInt(process.env.MAX_DOC_BYTES ?? String(8 * 1024 * 1024), 10);
const upload = () => FilesInterceptor('documents', 5, { storage: memoryStorage(), limits: { fileSize: MAX_DOC, files: 5 } });

export class SubmitVerificationDto {
  @IsIn(VERIFICATION_TYPES as unknown as string[]) type!: VerificationType;
  @IsOptional() @IsMongoId() listingId?: string;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}
export class ResubmitDto { @IsOptional() @IsString() @MaxLength(1000) note?: string; }
export class ReviewDto {
  @IsIn(['approve', 'reject', 'request_resubmission']) decision!: 'approve' | 'reject' | 'request_resubmission';
  @IsOptional() @IsString() @MaxLength(1000) message?: string;
  @IsOptional() @IsString() @MaxLength(2000) internalNotes?: string;
}
export class AdminVerificationsQuery extends PaginationDto {
  @IsOptional() @IsIn(['pending_review', 'verified', 'rejected', 'resubmission_required']) status?: string;
  @IsOptional() @IsIn(VERIFICATION_TYPES as unknown as string[]) type?: string;
}

async function pipeDoc(res: any, doc: { stream: NodeJS.ReadableStream; mime: string; name: string }) {
  res.setHeader('Content-Type', doc.mime);
  res.setHeader('Content-Disposition', 'attachment; filename="document"');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  doc.stream.pipe(res);
}

@ApiTags('verifications')
@Controller('verifications')
export class VerificationsController {
  constructor(private v: VerificationsService) {}

  @Roles('owner', 'agent') @Throttle({ default: { limit: 10, ttl: 60_000 } }) @Post() @ApiConsumes('multipart/form-data') @UseInterceptors(upload())
  submit(@CurrentUser() u: AuthUser, @Body() dto: SubmitVerificationDto, @UploadedFiles() files: Express.Multer.File[]) { return this.v.submit(u, dto, files); }

  @Get('my') my(@CurrentUser() u: AuthUser) { return this.v.mine(u); }

  @Roles('owner', 'agent') @HttpCode(200) @Post(':id/resubmit') @ApiConsumes('multipart/form-data') @UseInterceptors(upload())
  resubmit(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: ResubmitDto, @UploadedFiles() files: Express.Multer.File[]) { return this.v.resubmit(u, id, files, dto.note); }

  /** Submitters may re-open their own documents (authenticated streaming, no public URL). */
  @Get(':id/documents/:docId') async doc(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('docId') docId: string, @Req() req: any, @Res() res: any) {
    return pipeDoc(res, await this.v.openDocument(u, id, docId, req.id));
  }
}

@ApiTags('admin')
@Roles('admin', 'superadmin')
@Controller('admin/verifications')
export class AdminVerificationsController {
  constructor(private v: VerificationsService) {}

  @Get() list(@Query() q: AdminVerificationsQuery) { return this.v.adminList({ page: q.page ?? 1, limit: q.limit ?? 20, status: q.status, type: q.type }); }
  @Get(':id') get(@Param('id') id: string) { return this.v.adminGet(id); }
  @HttpCode(200) @Post(':id/review') review(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: ReviewDto, @Req() req: any) { return this.v.review(u, id, dto, req.id); }
  @Get(':id/documents/:docId') async doc(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('docId') docId: string, @Req() req: any, @Res() res: any) {
    return pipeDoc(res, await this.v.openDocument(u, id, docId, req.id));
  }
  @Roles('superadmin') @HttpCode(200) @Post('purge-expired') purge(@CurrentUser() u: AuthUser, @Req() req: any) { return this.v.purgeExpired(u, req.id); }
}
