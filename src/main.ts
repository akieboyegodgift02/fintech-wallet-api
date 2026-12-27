import 'dotenv/config'; // Must be at the very top!
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { AppModule } from './app.module';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';


async function bootstrap() {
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
  instance.get('/health', (_req: unknown, res: { json: (body: unknown) => void }) => {
    res.json({ status: 'ok', service: 'fintech-wallet-api', docs: '/api/docs' });
  });
  instance.get('/', (_req: unknown, res: { redirect: (url: string) => void }) => {
    res.redirect('/api/docs');
  });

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
      'JWT-auth', // This name here matches what we can use in controllers if needed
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

  const port = process.env.PORT || 3000;
  await app.listen(port);
  console.log(`🚀 Fintech Wallet Service running on port ${port}`);
}
bootstrap();