import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import { resolve } from 'node:path';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { loadConfig } from './config/configuration';

async function bootstrap() {
  if (typeof process.loadEnvFile === 'function') {
    try {
      process.loadEnvFile(resolve(__dirname, '..', '.env'));
    } catch {
      // .env file not found or already provided by environment
    }
  }
  const cfg = loadConfig(); // throws on unsafe/missing production config
  const app = await NestFactory.create(AppModule, { logger: ['error', 'warn', 'log'] });
  configureApp(app, cfg);
  app.enableShutdownHooks();
  await app.listen(cfg.port);
  const logger = new Logger('Bootstrap');
  logger.log(`EldoSpaces API listening on: http://localhost:${cfg.port}/${cfg.apiPrefix}`);
  if (!cfg.isProd) {
    logger.log(`Swagger docs available at: http://localhost:${cfg.port}/${cfg.apiPrefix}/docs`);
  }
}
bootstrap();
