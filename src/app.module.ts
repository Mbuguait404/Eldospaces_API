import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ThrottlerModule } from '@nestjs/throttler';
import { AppConfigModule } from './config/config.module';
import { APP_CONFIG, AppConfig } from './config/configuration';
import { AuditLogsModule } from './audit-logs/audit-logs.module';
import { NotificationsModule } from './notifications/notifications.module';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { ListingsModule } from './listings/listings.module';
import { LeadsModule } from './leads/leads.module';
import { ChatModule } from './chat/chat.module';
import { FavoritesModule } from './favorites/favorites.module';
import { SavedSearchesModule } from './saved-searches/saved-searches.module';
import { BookingsModule } from './bookings/bookings.module';
import { VerificationsModule } from './verifications/verifications.module';
import { UploadsModule } from './uploads/uploads.module';
import { AdminModule } from './admin/admin.module';
import { HealthController } from './health/health.controller';

@Module({
  imports: [
    AppConfigModule,
    MongooseModule.forRootAsync({
      inject: [APP_CONFIG],
      useFactory: (cfg: AppConfig) => ({ uri: cfg.mongodbUri, autoIndex: !cfg.isProd || process.env.AUTO_INDEX === 'true' }),
    }),
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 120, skipIf: () => process.env.THROTTLE_DISABLED === 'true' }]),
    AuditLogsModule, NotificationsModule, AuthModule, UsersModule,
    ListingsModule, LeadsModule, ChatModule, FavoritesModule, SavedSearchesModule,
    BookingsModule, VerificationsModule, UploadsModule, AdminModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
