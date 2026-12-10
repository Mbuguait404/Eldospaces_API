import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Transform } from 'class-transformer';
import { IsDateString, IsEmail, IsIn, IsMongoId, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { LeadsService } from './leads.service';
import { AuthUser, CurrentUser } from '../common/decorators';
import { PaginationDto } from '../common/dto';
import { LEAD_CHANNELS, LEAD_OUTCOMES, LEAD_STATUSES, LeadChannel, LeadOutcome, LeadStatus } from '../common/types/enums';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** No status/outcome/listerId/title here: the server controls all of those. */
export class CreateLeadDto {
  @IsMongoId() listingId!: string;
  @Transform(trim) @IsString() @MinLength(2) @MaxLength(120) name!: string;
  @IsOptional() @Transform(trim) @IsEmail() @MaxLength(254) email?: string;
  @IsOptional() @Transform(trim) @IsString() @MinLength(7) @MaxLength(30) phone?: string;
  @IsOptional() @IsIn(LEAD_CHANNELS as unknown as string[]) contactChannel?: LeadChannel;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(1000) message?: string;
  @IsOptional() @IsDateString() viewingAt?: string;
}
export class UpdateLeadStatusDto {
  @IsIn(LEAD_STATUSES as unknown as string[]) status!: LeadStatus;
  @IsOptional() @IsIn(LEAD_OUTCOMES as unknown as string[]) outcome?: LeadOutcome;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
  @IsOptional() @IsDateString() viewingAt?: string;
}
export class LeadsQueryDto extends PaginationDto {
  @IsOptional() @IsIn(LEAD_STATUSES as unknown as string[]) status?: string;
  @IsOptional() @IsMongoId() listingId?: string;
}

@ApiTags('leads')
@Controller('leads')
export class LeadsController {
  constructor(private leads: LeadsService) {}

  @Throttle({ default: { limit: 5, ttl: 60_000 } }) @Post()
  create(@Body() dto: CreateLeadDto, @CurrentUser() u: AuthUser) { return this.leads.create(u, dto); }

  @Get() list(@CurrentUser() u: AuthUser, @Query() q: LeadsQueryDto) { return this.leads.list(u, { page: q.page ?? 1, limit: q.limit ?? 20, status: q.status, listingId: q.listingId }); }

  @Get('my') listMine(@CurrentUser() u: AuthUser, @Query() q: LeadsQueryDto) { return this.leads.listMine(u, { page: q.page ?? 1, limit: q.limit ?? 20, status: q.status }); }

  @Patch(':id/status') status(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: UpdateLeadStatusDto) { return this.leads.updateStatus(u, id, dto); }
}
