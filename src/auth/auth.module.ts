import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { MongooseModule } from '@nestjs/mongoose';
import { ThrottlerGuard } from '@nestjs/throttler';
import { User, UserSchema } from '../users/user.schema';
import { Session, SessionSchema } from './session.schema';
import { SessionsService } from './sessions.service';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { GoogleVerifier } from './google-verifier';
import { SessionAuthGuard } from '../common/guards/session-auth.guard';
import { OriginGuard } from '../common/guards/origin.guard';
import { UsersService } from '../users/users.service';

@Module({
  imports: [MongooseModule.forFeature([{ name: User.name, schema: UserSchema }, { name: Session.name, schema: SessionSchema }])],
  controllers: [AuthController],
  providers: [
    SessionsService, AuthService, GoogleVerifier, UsersService,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: OriginGuard },
    { provide: APP_GUARD, useClass: SessionAuthGuard },
  ],
  exports: [SessionsService, GoogleVerifier],
})
export class AuthModule {}
