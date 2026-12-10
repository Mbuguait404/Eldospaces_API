import { Inject, Injectable, InternalServerErrorException } from '@nestjs/common';
import { createHash } from 'crypto';
import { promises as fs } from 'fs';
import * as path from 'path';
import { APP_CONFIG, AppConfig } from '../config/configuration';
import { randomToken } from '../common/crypto.util';

export interface StoredImage { url: string; publicId: string }

export const LOCAL_PUBLIC_DIR = path.join(process.cwd(), 'var', 'public-uploads');

/**
 * Public listing media. Cloudinary (signed, backend-mediated upload; secrets stay on the server)
 * when configured; local disk fallback is for development/test only (production config requires Cloudinary).
 */
@Injectable()
export class PublicStorageService {
  constructor(@Inject(APP_CONFIG) private cfg: AppConfig) {}

  async saveImage(buf: Buffer, mime: string, ext: string, ownerId: string): Promise<StoredImage> {
    const c = this.cfg.cloudinary;
    if (c.cloudName && c.apiKey && c.apiSecret) return this.toCloudinary(buf, mime, ownerId);
    if (this.cfg.isProd) throw new InternalServerErrorException('Image storage is not configured');
    await fs.mkdir(LOCAL_PUBLIC_DIR, { recursive: true });
    const name = `${randomToken(12)}.${ext}`;
    await fs.writeFile(path.join(LOCAL_PUBLIC_DIR, name), buf);
    return { url: `/${this.cfg.apiPrefix}/uploads/public/${name}`, publicId: `local/${name}` };
  }

  private async toCloudinary(buf: Buffer, mime: string, ownerId: string): Promise<StoredImage> {
    const { cloudName, apiKey, apiSecret } = this.cfg.cloudinary;
    const timestamp = String(Math.floor(Date.now() / 1000));
    const folder = 'eldospaces/listings';
    const toSign = `folder=${folder}&timestamp=${timestamp}`;
    const signature = createHash('sha1').update(toSign + apiSecret).digest('hex');
    const form = new FormData();
    form.set('file', new Blob([new Uint8Array(buf)], { type: mime }), 'upload');
    form.set('api_key', apiKey!);
    form.set('timestamp', timestamp);
    form.set('folder', folder);
    form.set('signature', signature);
    const res = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, { method: 'POST', body: form });
    if (!res.ok) throw new InternalServerErrorException('Image upload failed');
    const json: any = await res.json();
    return { url: json.secure_url, publicId: json.public_id };
  }
}
