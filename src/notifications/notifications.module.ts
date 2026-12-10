import { Global, Module } from '@nestjs/common';
import { UniflowModule } from '../integrations/uniflow/uniflow.module';
import { EmailService } from './email.service';

@Global()
@Module({ imports: [UniflowModule], providers: [EmailService], exports: [EmailService] })
export class NotificationsModule {}
