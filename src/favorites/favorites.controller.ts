import { Controller, Delete, Get, HttpCode, Param, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { FavoritesService } from './favorites.service';
import { AuthUser, CurrentUser } from '../common/decorators';

@ApiTags('favorites')
@Controller('favorites')
export class FavoritesController {
  constructor(private favs: FavoritesService) {}
  @Get() list(@CurrentUser() u: AuthUser) { return this.favs.list(u.id); }
  @HttpCode(200) @Post(':listingId') add(@CurrentUser() u: AuthUser, @Param('listingId') id: string) { return this.favs.add(u.id, id); }
  @Delete(':listingId') remove(@CurrentUser() u: AuthUser, @Param('listingId') id: string) { return this.favs.remove(u.id, id); }
}
