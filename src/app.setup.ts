import { INestApplication, ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import cookieParser = require('cookie-parser');
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { requestIdMiddleware } from './common/request-id.middleware';
import { AppConfig } from './config/configuration';

export function configureApp(app: INestApplication, cfg: AppConfig) {
  const server = (app as any).getHttpAdapter().getInstance();
  if (cfg.isProd) server.set('trust proxy', 1);
  server.disable('x-powered-by');
  app.use(requestIdMiddleware);
  app.use(helmet());
  app.use(cookieParser());
  app.setGlobalPrefix(cfg.apiPrefix);
  app.enableCors({
    origin: (origin: string | undefined, cb: (e: Error | null, ok?: boolean) => void) =>
      cb(null, !origin || cfg.allowedOrigins.includes(origin)),
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'],
  });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, transformOptions: { enableImplicitConversion: false } }));
  app.useGlobalFilters(new AllExceptionsFilter());
  if (!cfg.isProd) {
    const doc = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().setTitle('EldoSpaces API').setVersion('1.0').addBearerAuth().addCookieAuth('es_at').build(),
    );
    SwaggerModule.setup(`${cfg.apiPrefix}/docs`, app, doc);
  }
}
