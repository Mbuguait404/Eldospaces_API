import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller';
import { BookingsModule } from '../bookings/bookings.module';
import { VerificationsModule } from '../verifications/verifications.module';

@Module({ imports: [BookingsModule, VerificationsModule], controllers: [AdminController] })
export class AdminModule {}
