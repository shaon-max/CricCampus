import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import fs from 'node:fs';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { config } from './config';

export async function createApp() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: ['error', 'warn', 'log'] });
  app.set('trust proxy', 1);
  app.setGlobalPrefix('api');
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' }, contentSecurityPolicy: false }));
  app.use(cookieParser());
  app.useBodyParser('json', { limit: '1mb' });
  app.enableCors({ origin: config.corsOrigins, credentials: true });
  fs.mkdirSync(config.uploadDir, { recursive: true });
  app.useStaticAssets(config.uploadDir, {
    prefix: '/uploads/',
    setHeaders: (res) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=86400');
    },
  });
  const doc = new DocumentBuilder()
    .setTitle('CricCampus API')
    .setDescription('Campus cricket management, live scoring, rankings and tournaments for Bangladesh. Auth: httpOnly cookie (cc_at) or Bearer token. Cookie-authenticated writes need header `x-cc-csrf: 1`.')
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, doc));
  app.enableShutdownHooks();
  return app;
}

async function bootstrap() {
  const app = await createApp();
  await app.listen(config.port);
  Logger.log(`CricCampus API on http://localhost:${config.port}/api  (docs: /api/docs)`, 'Bootstrap');
}

if (require.main === module) void bootstrap();
