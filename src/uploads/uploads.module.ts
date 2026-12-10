import { Global, Module } from '@nestjs/common';
import { UploadsController } from './uploads.controller';
import { PublicStorageService } from './public-storage.service';
import { PrivateStorageService } from './private-storage.service';

@Global()
@Module({ controllers: [UploadsController], providers: [PublicStorageService, PrivateStorageService], exports: [PublicStorageService, PrivateStorageService] })
export class UploadsModule {}
