import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection } from 'mongoose';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../common/decorators';

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(@InjectConnection() private conn: Connection) {}

  @Public() @SkipThrottle() @Get()
  check() {
    if (this.conn.readyState !== 1) throw new ServiceUnavailableException('Database not connected');
    return { status: 'ok', time: new Date().toISOString() };
  }
}
