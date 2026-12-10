import { Global, Module } from '@nestjs/common';
import { UniflowService } from './uniflow.service';

@Global()
@Module({
  providers: [UniflowService],
  exports: [UniflowService],
})
export class UniflowModule {}
