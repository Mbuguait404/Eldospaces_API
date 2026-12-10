import { Body, Controller, Get, Param, Post, Query, Req, Sse } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Transform } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsMongoId, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { Request } from 'express';
import { ChatService } from './chat.service';
import { QUICK_QUESTION_PROMPTS, QuickQuestionKey } from './chat.logic';
import { AuthUser, CurrentUser } from '../common/decorators';
import { PaginationDto } from '../common/dto';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const QUICK_KEYS = Object.keys(QUICK_QUESTION_PROMPTS);

export class StartConversationDto {
  @IsMongoId() listingId!: string;
  @IsOptional() @Transform(trim) @IsString() @MinLength(1) @MaxLength(2000) body?: string;
  @IsOptional() @IsIn(QUICK_KEYS) quickQuestionKey?: QuickQuestionKey;
  @IsOptional() @IsDateString() viewingAt?: string;
}

export class SendMessageDto {
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(2000) body!: string;
  @IsOptional() @IsIn(['text', 'quick_question', 'viewing_proposal']) type?: 'text' | 'quick_question' | 'viewing_proposal';
  @IsOptional() @IsIn(QUICK_KEYS) quickQuestionKey?: QuickQuestionKey;
  @IsOptional() @IsDateString() viewingAt?: string;
}

export class RespondViewingDto {
  @IsIn(['accepted', 'declined', 'rescheduled']) decision!: 'accepted' | 'declined' | 'rescheduled';
  @IsOptional() @IsDateString() viewingAt?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(500) note?: string;
}

export class ReportConversationDto {
  @IsIn(['scam', 'harassment', 'off_platform_fee', 'inaccurate', 'other']) reason!: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(1000) details?: string;
}

export class ListConversationsQueryDto extends PaginationDto {
  @IsOptional() @IsIn(['all', 'seeker', 'lister']) scope?: 'all' | 'seeker' | 'lister' = 'all';
  @IsOptional() @IsMongoId() listingId?: string;
  @IsOptional() @Transform(({ value }) => value === 'true' || value === true) @IsBoolean() unreadOnly?: boolean;
}

@ApiTags('conversations')
@Controller('conversations')
export class ChatController {
  constructor(private chat: ChatService) {}

  @Sse('stream')
  stream(@CurrentUser() u: AuthUser) {
    return this.chat.streamForUser(u.id);
  }

  @Get()
  list(@CurrentUser() u: AuthUser, @Query() q: ListConversationsQueryDto) {
    return this.chat.listConversations(u, {
      page: q.page ?? 1,
      limit: q.limit ?? 20,
      scope: q.scope,
      listingId: q.listingId,
      unreadOnly: q.unreadOnly,
    });
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post()
  startOrSend(@CurrentUser() u: AuthUser, @Body() dto: StartConversationDto) {
    return this.chat.startOrSend(u, dto);
  }

  @Get(':id')
  getOne(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.chat.getConversation(u, id);
  }

  @Get(':id/messages')
  listMessages(@CurrentUser() u: AuthUser, @Param('id') id: string, @Query() q: PaginationDto) {
    return this.chat.listMessages(u, id, { page: q.page ?? 1, limit: q.limit ?? 50 });
  }

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post(':id/messages')
  sendMessage(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: SendMessageDto) {
    return this.chat.sendMessage(u, id, dto);
  }

  @Post(':id/viewing-respond')
  respondViewing(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: RespondViewingDto) {
    return this.chat.respondToViewing(u, id, dto);
  }

  @Post(':id/share-contact')
  shareContact(@CurrentUser() u: AuthUser, @Param('id') id: string, @Req() req: Request) {
    return this.chat.shareContact(u, id, (req as any).id);
  }

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post(':id/report')
  report(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: ReportConversationDto, @Req() req: Request) {
    return this.chat.reportConversation(u, id, dto, (req as any).id);
  }
}
