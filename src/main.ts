import 'dotenv/config'; // Must be at the very top!
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { AppModule } from './app.module.js';

type ExpressHandler = (req: IncomingMessage, res: ServerResponse) => void;

async function createApp() {
  const app = await NestFactory.create(AppModule);

  app.enableCors();

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  const httpAdapter = app.getHttpAdapter();
  const instance = httpAdapter.getInstance();
  instance.get(
    '/health',
    (_req: unknown, res: { json: (body: unknown) => void }) => {
      res.json({
        status: 'ok',
        service: 'fintech-wallet-api',
        docs: '/api/docs',
      });
    },
  );
  instance.get(
    '/',
    (_req: unknown, res: { redirect: (url: string) => void }) => {
      res.redirect('/api/docs');
    },
  );

  const config = new DocumentBuilder()
    .setTitle('Fintech Wallet API')
    .setDescription(
      'Concurrency-safe digital wallet API built with NestJS, TypeORM, and PostgreSQL. Features pessimistic row-level locking, deterministic lock ordering, a correlated double-entry-style ledger, and lock-serialized rule-based fraud checks. Note: POST /wallet/deposit is simulated for demo/testing purposes.',
    )
    .setVersion('1.0')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        name: 'JWT',
        description: 'Enter JWT token',
        in: 'header',
      },
      'JWT-auth',
    )
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api/docs', app, document, {
    customSiteTitle: 'Fintech Wallet API — Swagger Docs',
    customCssUrl: [
      'https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.34.0/swagger-ui.css',
    ],
    customJs: [
      'https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.34.0/swagger-ui-bundle.js',
      'https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.34.0/swagger-ui-standalone-preset.js',
    ],
  });

  await app.init();
  return { app, instance: instance as ExpressHandler };
}

let cachedHandlerPromise: Promise<ExpressHandler> | null = null;

async function getServerlessHandler(): Promise<ExpressHandler> {
  if (!cachedHandlerPromise) {
    cachedHandlerPromise = createApp()
      .then(({ instance }) => instance)
      .catch((error) => {
        cachedHandlerPromise = null;
        throw error;
      });
  }
  return cachedHandlerPromise;
}

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
) {
  const expressApp = await getServerlessHandler();
  return expressApp(req, res);
}

if (!process.env.VERCEL) {
  const port = process.env.PORT || 3000;
  createApp()
    .then(({ app }) => app.listen(port))
    .then(() => {
      console.log(`🚀 Fintech Wallet Service running on port ${port}`);
    });
}
