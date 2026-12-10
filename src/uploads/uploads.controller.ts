import { BadRequestException, Controller, Get, Param, PayloadTooLargeException, Post, Res, UploadedFile, UseInterceptors, Inject, NotFoundException } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { memoryStorage } from 'multer';
import * as path from 'path';
import { PublicStorageService, LOCAL_PUBLIC_DIR } from './public-storage.service';
import { detectFileType, IMAGE_MIMES } from './file-type.util';
import { AuthUser, CurrentUser, Public, Roles } from '../common/decorators';
import { APP_CONFIG, AppConfig } from '../config/configuration';

const MAX = parseInt(process.env.MAX_IMAGE_BYTES ?? String(5 * 1024 * 1024), 10);

@ApiTags('uploads')
@Controller('uploads')
export class UploadsController {
  constructor(private storage: PublicStorageService, @Inject(APP_CONFIG) private cfg: AppConfig) {}

  /** Listing images: only owners/agents/admins. Content is sniffed; extension/MIME from the client are ignored. */
  @Roles('owner', 'agent', 'admin', 'superadmin')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('listing-image')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: MAX, files: 1 } }))
  async listingImage(@CurrentUser() u: AuthUser, @UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('file is required');
    if (file.size > this.cfg.upload.maxImageBytes) throw new PayloadTooLargeException('Image too large');
    const t = detectFileType(file.buffer);
    if (!t || !IMAGE_MIMES.includes(t.mime)) throw new BadRequestException('Only JPEG, PNG or WebP images are allowed');
    return this.storage.saveImage(file.buffer, t.mime, t.ext, u.id);
  }

  /** Dev/test only: serves locally stored public images. Not routed in production. */
  @Public() @Get('public/:name')
  async local(@Param('name') name: string, @Res() res: any) {
    if (this.cfg.isProd || !/^[A-Za-z0-9_-]+\.(jpg|png|webp)$/.test(name)) throw new NotFoundException();
    res.sendFile(path.join(LOCAL_PUBLIC_DIR, name), (err: unknown) => { if (err && !res.headersSent) res.status(404).json({ statusCode: 404, message: 'Not found' }); });
  }
}
