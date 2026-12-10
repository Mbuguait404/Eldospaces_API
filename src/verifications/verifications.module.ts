import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Verification, VerificationSchema } from './verification.schema';
import { VerificationsService } from './verifications.service';
import { AdminVerificationsController, VerificationsController } from './verifications.controller';

@Module({
  imports: [MongooseModule.forFeature([{ name: Verification.name, schema: VerificationSchema }])],
  providers: [VerificationsService], controllers: [VerificationsController, AdminVerificationsController], exports: [VerificationsService],
})
export class VerificationsModule {}
