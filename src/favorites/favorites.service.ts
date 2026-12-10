import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Favorite } from './favorite.schema';
import { Listing } from '../listings/listing.schema';
import { toPublicListing } from '../listings/listings.service';
import { assertObjectId } from '../common/dto';

@Injectable()
export class FavoritesService {
  constructor(@InjectModel(Favorite.name) private model: Model<Favorite>, @InjectModel(Listing.name) private listings: Model<Listing>) {}

  async list(userId: string) {
    const favs = await this.model.find({ userId: new Types.ObjectId(userId) }).sort({ createdAt: -1 }).limit(500).lean();
    const ids = favs.map((f) => f.listingId);
    const found = await this.listings.find({ _id: { $in: ids }, status: { $in: ['available', 'rented', 'sold'] }, moderationStatus: 'approved' }).populate('listerId', 'name isVerified role').lean();
    const byId = new Map(found.map((l) => [String(l._id), l]));
    return {
      listingIds: favs.map((f) => String(f.listingId)),
      items: favs.map((f) => byId.get(String(f.listingId))).filter(Boolean).map(toPublicListing),
    };
  }

  async add(userId: string, listingId: string) {
    assertObjectId(listingId, 'listingId');
    const l = await this.listings.findOne({ _id: listingId, status: { $in: ['available', 'rented', 'sold'] }, moderationStatus: 'approved' }).select('_id').lean();
    if (!l) throw new NotFoundException('Listing not found');
    await this.model.updateOne({ userId: new Types.ObjectId(userId), listingId: l._id }, { $setOnInsert: { userId: new Types.ObjectId(userId), listingId: l._id } }, { upsert: true }); // idempotent
    return { listingId, favorited: true };
  }

  async remove(userId: string, listingId: string) {
    assertObjectId(listingId, 'listingId');
    await this.model.deleteOne({ userId: new Types.ObjectId(userId), listingId: new Types.ObjectId(listingId) });
    return { listingId, favorited: false };
  }
}
