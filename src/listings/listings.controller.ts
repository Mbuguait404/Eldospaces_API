import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ListingsService } from './listings.service';
import { CreateListingDto, MineQueryDto, ReportDto, SearchListingsDto, StatusDto, UpdateListingDto } from './dto/listing.dto';
import { AuthUser, CurrentUser, Public } from '../common/decorators';

@ApiTags('listings')
@Controller('listings')
export class ListingsController {
  constructor(private listings: ListingsService) {}

  @Public() @Get() search(@Query() q: SearchListingsDto) { return this.listings.search(q); }

  // Declared before ':idOrSlug' so "mine" is not treated as a slug.
  @Get('mine') mine(@CurrentUser() u: AuthUser, @Query() q: MineQueryDto) { return this.listings.mine(u, { page: q.page ?? 1, limit: q.limit ?? 20, status: q.status }); }
  @Get(':id/manage') manage(@CurrentUser() u: AuthUser, @Param('id') id: string, @Req() req: any) { return this.listings.getManaged(u, id, req.id); }

  @Public() @Get(':idOrSlug') get(@Param('idOrSlug') idOrSlug: string, @CurrentUser() u?: AuthUser) { return this.listings.getPublic(idOrSlug, u); }

  @Post() create(@CurrentUser() u: AuthUser, @Body() dto: CreateListingDto) { return this.listings.create(u, dto); }
  @Patch(':id') update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: UpdateListingDto, @Req() req: any) { return this.listings.update(u, id, dto, req.id); }
  @HttpCode(200) @Post(':id/publish') publish(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.listings.publish(u, id); }
  @Patch(':id/status') status(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: StatusDto) { return this.listings.setStatus(u, id, dto.status); }
  @HttpCode(200) @Post(':id/reconfirm') reconfirm(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.listings.reconfirm(u, id); }
  @Delete(':id') remove(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.listings.remove(u, id); }

  @Public() @Throttle({ default: { limit: 5, ttl: 60_000 } }) @HttpCode(201) @Post(':id/report')
  report(@Param('id') id: string, @Body() dto: ReportDto, @CurrentUser() u?: AuthUser) { return this.listings.report(u, id, dto); }
}
