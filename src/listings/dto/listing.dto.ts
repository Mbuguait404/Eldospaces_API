import { PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsIn, IsInt, IsLatitude, IsLongitude, IsNumber, IsOptional, IsString, IsUrl, Max, MaxLength, Min,
  MinLength, ValidateNested,
} from 'class-validator';
import { PROPERTY_CATEGORIES, PropertyCategory, TRANSACTION_TYPES, TransactionType } from '../../common/types/enums';
import { PaginationDto } from '../../common/dto';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const num = ({ value }: { value: unknown }) => (value === undefined || value === '' ? undefined : Number(value));

export class LocationDto {
  @IsOptional() @Transform(trim) @IsString() @MaxLength(60) county?: string;
  @Transform(trim) @IsString() @MinLength(2) @MaxLength(80) town!: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(80) estate?: string;
  @IsOptional() @IsLatitude() lat?: number;
  @IsOptional() @IsLongitude() lng?: number;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(120) landmark?: string;
}
export class ImageDto {
  /** Must be a URL returned by POST /uploads/listing-image; enforced in ListingsService.assertImageUrls. */
  @IsString() @MaxLength(600) url!: string;
  @IsOptional() @IsString() @MaxLength(200) publicId?: string;
  @IsOptional() @IsString() @MaxLength(200) caption?: string;
}
export class ShortStayDto {
  @IsInt() @Min(1) @Max(50) maxGuests!: number;
  @IsOptional() @IsInt() @Min(1) @Max(365) minNights?: number;
  @IsOptional() @IsNumber() @Min(0) cleaningFee?: number;
  @IsOptional() @IsString() @MaxLength(10) checkInTime?: string;
  @IsOptional() @IsString() @MaxLength(10) checkOutTime?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) houseRules?: string[];
}
export class CommercialDto {
  @IsOptional() @IsString() @MaxLength(60) commercialType?: string;
  @IsOptional() @IsNumber() @Min(0) floorArea?: number;
  @IsOptional() @IsInt() @Min(0) parkingSpaces?: number;
}

/** Note: listerId, status, verification and counters are deliberately absent (forbidNonWhitelisted rejects them). */
export class CreateListingDto {
  @Transform(trim) @IsString() @MinLength(5) @MaxLength(150) title!: string;
  @Transform(trim) @IsString() @MinLength(20) @MaxLength(5000) description!: string;
  @IsIn(PROPERTY_CATEGORIES as unknown as string[]) category!: PropertyCategory;
  @IsIn(TRANSACTION_TYPES as unknown as string[]) transactionType!: TransactionType;
  @IsNumber() @Min(1) @Max(10_000_000_000) price!: number;
  @IsIn(['month', 'night', 'year', 'total']) pricePeriod!: string;
  @IsOptional() @IsNumber() @Min(0) deposit?: number;
  @IsOptional() @IsInt() @Min(0) @Max(50) bedrooms?: number;
  @IsOptional() @IsInt() @Min(0) @Max(50) bathrooms?: number;
  @IsOptional() @IsInt() @Min(0) @Max(200) rooms?: number;
  @IsOptional() @IsNumber() @Min(0) sizeSqm?: number;
  @IsOptional() @IsNumber() @Min(0) landSizeAcres?: number;
  @IsOptional() @IsIn(['furnished', 'semi_furnished', 'unfurnished']) furnishing?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(40) @IsString({ each: true }) @MaxLength(60, { each: true }) amenities?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(40) @IsString({ each: true }) @MaxLength(60, { each: true }) features?: string[];
  @ValidateNested() @Type(() => LocationDto) location!: LocationDto;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(300) exactAddress?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => ImageDto) images?: ImageDto[];
  @IsOptional() @ValidateNested() @Type(() => ShortStayDto) shortStay?: ShortStayDto;
  @IsOptional() @ValidateNested() @Type(() => CommercialDto) commercial?: CommercialDto;
}
export class UpdateListingDto extends PartialType(CreateListingDto) {}

export class StatusDto { @IsIn(['available', 'unavailable', 'rented', 'sold']) status!: string; }
export class ReportDto {
  @IsIn(['scam', 'inaccurate', 'unavailable', 'duplicate', 'inappropriate', 'other']) reason!: string;
  @IsOptional() @IsString() @MaxLength(1000) details?: string;
}

export class SearchListingsDto extends PaginationDto {
  @IsOptional() @Transform(trim) @IsString() @MaxLength(100) q?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(60) county?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(80) town?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(80) estate?: string;
  @IsOptional() @IsIn(TRANSACTION_TYPES as unknown as string[]) transactionType?: string;
  @IsOptional() @IsIn(PROPERTY_CATEGORIES as unknown as string[]) category?: string;
  @IsOptional() @Transform(num) @IsNumber() @Min(0) minPrice?: number;
  @IsOptional() @Transform(num) @IsNumber() @Min(0) maxPrice?: number;
  @IsOptional() @Transform(num) @IsInt() @Min(0) bedrooms?: number;
  @IsOptional() @Transform(num) @IsInt() @Min(0) bathrooms?: number;
  @IsOptional() @IsIn(['furnished', 'semi_furnished', 'unfurnished']) furnishing?: string;
  @IsOptional() @Transform(({ value }) => value === 'true' || value === true) verified?: boolean;
  @IsOptional() @Transform(num) @IsInt() @Min(1) guests?: number;
  @IsOptional() @IsIn(['relevance', 'newest', 'price_asc', 'price_desc']) sort?: string = 'relevance';
}
export class MineQueryDto extends PaginationDto {
  @IsOptional() @IsIn(['available', 'unavailable', 'rented', 'sold', 'draft']) status?: string;
}
