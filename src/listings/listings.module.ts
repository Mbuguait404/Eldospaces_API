import { Global, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Listing, ListingReport, ListingReportSchema, ListingSchema } from './listing.schema';
import { ListingsService } from './listings.service';
import { ListingsController } from './listings.controller';

@Global()
@Module({
  imports: [MongooseModule.forFeature([{ name: Listing.name, schema: ListingSchema }, { name: ListingReport.name, schema: ListingReportSchema }])],
  providers: [ListingsService],
  controllers: [ListingsController],
  exports: [ListingsService, MongooseModule],
})
export class ListingsModule {}
