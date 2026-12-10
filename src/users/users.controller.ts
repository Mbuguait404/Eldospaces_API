import { Body, Controller, Get, HttpCode, Patch, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, IsUrl, MaxLength, MinLength } from 'class-validator';
import { UsersService } from './users.service';
import { AuthUser, CurrentUser } from '../common/decorators';

export class UpdateProfileDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) name?: string;
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @IsOptional() @IsUrl({ protocols: ['https'], require_protocol: true }) @MaxLength(500) profilePhotoUrl?: string;
  @IsOptional() @IsIn(['seeker', 'owner', 'agent']) requestedAccountType?: string;
}

export class ActivateListerDto { @IsIn(['owner', 'agent']) accountType!: 'owner' | 'agent'; }

@ApiTags('users')
@Controller('users')
export class UsersController {
  constructor(private users: UsersService) {}

  @Get('me') me(@CurrentUser() u: AuthUser) { return this.users.getPublic(u.id); }

  /** Whitelisted fields only; role/accountStatus/verification can never change here. */
  @Patch('me') update(@CurrentUser() u: AuthUser, @Body() dto: UpdateProfileDto) { return this.users.updateProfile(u.id, dto); }

  @HttpCode(200) @Post('me/activate-lister')
  activate(@CurrentUser() u: AuthUser, @Body() dto: ActivateListerDto, @Req() req: any) { return this.users.activateLister(u, dto.accountType, req.id); }
}
