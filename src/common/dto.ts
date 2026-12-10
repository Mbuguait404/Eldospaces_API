import { Transform } from 'class-transformer';
import { IsInt, IsMongoId, IsOptional, Max, Min } from 'class-validator';
import { BadRequestException } from '@nestjs/common';
import { isValidObjectId } from 'mongoose';

export class PaginationDto {
  @IsOptional() @Transform(({ value }) => parseInt(value, 10)) @IsInt() @Min(1) page?: number = 1;
  @IsOptional() @Transform(({ value }) => parseInt(value, 10)) @IsInt() @Min(1) @Max(50) limit?: number = 20;
}

export class IdParam {
  @IsMongoId() id!: string;
}

export function assertObjectId(id: string, label = 'id'): void {
  if (!isValidObjectId(id) || String(id).length !== 24) throw new BadRequestException(`Invalid ${label}`);
}

export function pageMeta(total: number, page: number, limit: number) {
  return { total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) };
}

export function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
