import { Body, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsInt, IsMongoId, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { BookingsService } from './bookings.service';
import { AuthUser, CurrentUser, Public } from '../common/decorators';
import { PaginationDto } from '../common/dto';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** No total, nightlyRate, nights, status or hostId accepted from the client. */
export class CreateBookingDto {
  @IsMongoId() listingId!: string;
  @Matches(DATE) checkIn!: string;
  @Matches(DATE) checkOut!: string;
  @IsInt() @Min(1) @Max(50) guests!: number;
  @IsOptional() @Transform(trim) @IsString() @MinLength(2) @MaxLength(120) name?: string;
  @IsOptional() @Transform(trim) @IsEmail() email?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(30) phone?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(1000) specialRequests?: string;
}
export class RespondDto { @IsIn(['accept', 'decline']) decision!: 'accept' | 'decline'; @IsOptional() @IsString() @MaxLength(1000) message?: string; }
export class CancelDto { @IsOptional() @IsString() @MaxLength(500) reason?: string; }
export class BookingsQueryDto extends PaginationDto { @IsOptional() @IsIn(['requested', 'accepted', 'declined', 'cancelled', 'completed']) status?: string; }
export class AvailabilityQueryDto { @Matches(DATE) from!: string; @Matches(DATE) to!: string; }

@ApiTags('bookings')
@Controller('bookings')
export class BookingsController {
  constructor(private bookings: BookingsService) {}

  @Throttle({ default: { limit: 10, ttl: 60_000 } }) @Post()
  create(@CurrentUser() u: AuthUser, @Body() dto: CreateBookingDto) { return this.bookings.create(u, dto); }

  @Get('my') my(@CurrentUser() u: AuthUser, @Query() q: BookingsQueryDto) { return this.bookings.my(u, { page: q.page ?? 1, limit: q.limit ?? 20, status: q.status }); }
  @Get('host') host(@CurrentUser() u: AuthUser, @Query() q: BookingsQueryDto) { return this.bookings.host(u, { page: q.page ?? 1, limit: q.limit ?? 20, status: q.status }); }

  @Public() @Get('availability/:listingId')
  availability(@Param('listingId') id: string, @Query() q: AvailabilityQueryDto) { return this.bookings.unavailableNights(id, q.from, q.to); }

  @Get(':id') get(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.bookings.get(u, id); }
  @HttpCode(200) @Post(':id/respond') respond(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: RespondDto, @Req() req: any) { return this.bookings.respond(u, id, dto.decision, dto.message, req.id); }
  @HttpCode(200) @Post(':id/cancel') cancel(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: CancelDto, @Req() req: any) { return this.bookings.cancel(u, id, dto.reason, req.id); }
  @HttpCode(200) @Post(':id/complete') complete(@CurrentUser() u: AuthUser, @Param('id') id: string, @Req() req: any) { return this.bookings.complete(u, id, req.id); }
}
