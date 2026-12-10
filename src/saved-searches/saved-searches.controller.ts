import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { SavedSearch } from './saved-search.schema';
import { AuthUser, CurrentUser } from '../common/decorators';
import { assertObjectId } from '../common/dto';
import { PROPERTY_CATEGORIES, TRANSACTION_TYPES } from '../common/types/enums';
import { NotFoundException, ConflictException as Conflict } from '@nestjs/common';

/** Same whitelist as public search, minus pagination/sorting. Unknown keys are rejected. */
export class SearchFiltersDto {
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @IsString() @MaxLength(60) county?: string;
  @IsOptional() @IsString() @MaxLength(80) town?: string;
  @IsOptional() @IsString() @MaxLength(80) estate?: string;
  @IsOptional() @IsIn(TRANSACTION_TYPES as unknown as string[]) transactionType?: string;
  @IsOptional() @IsIn(PROPERTY_CATEGORIES as unknown as string[]) category?: string;
  @IsOptional() @IsNumber() @Min(0) minPrice?: number;
  @IsOptional() @IsNumber() @Min(0) maxPrice?: number;
  @IsOptional() @IsInt() @Min(0) bedrooms?: number;
  @IsOptional() @IsInt() @Min(0) bathrooms?: number;
  @IsOptional() @IsIn(['furnished', 'semi_furnished', 'unfurnished']) furnishing?: string;
  @IsOptional() @IsBoolean() verified?: boolean;
  @IsOptional() @IsInt() @Min(1) guests?: number;
}
export class CreateSavedSearchDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value)) @IsString() @MinLength(1) @MaxLength(100) title!: string;
  @ValidateNested() @Type(() => SearchFiltersDto) filters!: SearchFiltersDto;
  @IsOptional() @IsBoolean() alertsEnabled?: boolean;
}
export class AlertsDto { @IsBoolean() alertsEnabled!: boolean; }

const MAX_PER_USER = 50;

@ApiTags('saved-searches')
@Controller('saved-searches')
export class SavedSearchesController {
  constructor(@InjectModel(SavedSearch.name) private model: Model<SavedSearch>) {}

  @Get() list(@CurrentUser() u: AuthUser) { return this.model.find({ userId: new Types.ObjectId(u.id) }).sort({ createdAt: -1 }).lean(); }

  @Post() async create(@CurrentUser() u: AuthUser, @Body() dto: CreateSavedSearchDto) {
    if ((await this.model.countDocuments({ userId: new Types.ObjectId(u.id) })) >= MAX_PER_USER) throw new Conflict(`You can save at most ${MAX_PER_USER} searches`);
    const doc = await this.model.create({ userId: new Types.ObjectId(u.id), title: dto.title, filters: { ...dto.filters }, alertsEnabled: dto.alertsEnabled ?? false });
    return doc.toObject();
  }

  @Patch(':id/alerts') async alerts(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: AlertsDto) {
    assertObjectId(id);
    const doc = await this.model.findOneAndUpdate({ _id: id, userId: new Types.ObjectId(u.id) }, { alertsEnabled: dto.alertsEnabled }, { new: true }).lean();
    if (!doc) throw new NotFoundException('Saved search not found');
    return doc;
  }

  @Delete(':id') @HttpCode(200) async remove(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    assertObjectId(id);
    const r = await this.model.deleteOne({ _id: id, userId: new Types.ObjectId(u.id) });
    if (!r.deletedCount) throw new NotFoundException('Saved search not found');
    return { deleted: true };
  }
}
