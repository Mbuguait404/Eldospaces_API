import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { SavedSearch, SavedSearchSchema } from './saved-search.schema';
import { SavedSearchesController } from './saved-searches.controller';

@Module({ imports: [MongooseModule.forFeature([{ name: SavedSearch.name, schema: SavedSearchSchema }])], controllers: [SavedSearchesController] })
export class SavedSearchesModule {}
