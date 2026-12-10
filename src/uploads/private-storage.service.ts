import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection, mongo, Types } from 'mongoose';
import { Readable } from 'stream';

/**
 * Private storage for verification documents, backed by MongoDB GridFS.
 * No public URLs exist: files can only be streamed through authenticated, authorised,
 * audited endpoints. Swap this class for an S3-style provider with presigned, expiring
 * URLs if volume outgrows the database.
 */
@Injectable()
export class PrivateStorageService {
  constructor(@InjectConnection() private conn: Connection) {}

  private bucket() {
    return new mongo.GridFSBucket(this.conn.db!, { bucketName: 'private_docs' });
  }

  async save(buf: Buffer, meta: { ownerId: string; mime: string; originalName: string }): Promise<string> {
    const stream = this.bucket().openUploadStream(meta.originalName.slice(0, 120), { metadata: { ownerId: meta.ownerId, mime: meta.mime } });
    await new Promise<void>((resolve, reject) => {
      Readable.from(buf).pipe(stream).on('error', reject).on('finish', () => resolve());
    });
    return String(stream.id);
  }

  async open(fileId: string) {
    const id = new Types.ObjectId(fileId);
    const files = await this.bucket().find({ _id: id }).toArray();
    if (!files.length) throw new NotFoundException('Document not found');
    return { stream: this.bucket().openDownloadStream(id), mime: (files[0].metadata as any)?.mime as string, name: files[0].filename };
  }

  async delete(fileId: string) {
    try { await this.bucket().delete(new Types.ObjectId(fileId)); } catch { /* already gone */ }
  }
}
