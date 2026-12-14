import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule, ObserveInstrument } from './app.module.js';
import { compressionMiddleware } from './common/middleware/compression.middleware.js';
import { RedisIoAdapter } from './common/adapters/redis-io.adapter.js';
import { getAllowedCorsOrigins } from './common/utils/cors-origins.util.js';
import { startKeepAlive } from './common/utils/keep-alive.util.js';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    instrument: ObserveInstrument,
  });
  app.enableShutdownHooks(['SIGTERM', 'SIGINT']);

  const configService = app.get(ConfigService);
  const websocketAdapter = new RedisIoAdapter(app, configService);
  await websocketAdapter.connectToRedis();
  app.useWebSocketAdapter(websocketAdapter);

  // Configure trusted reverse proxy hops (e.g. '1', 'loopback', or 'false')
  const trustProxy = configService.get<string>('TRUST_PROXY', 'false');
  if (trustProxy === 'true') {
    app.set('trust proxy', 1);
  } else if (trustProxy !== 'false') {
    const hops = Number(trustProxy);
    app.set('trust proxy', Number.isNaN(hops) ? trustProxy : hops);
  } else {
    app.set('trust proxy', false);
  }

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'validator.swagger.io'],
          scriptSrc: ["'self'", "'unsafe-inline'"],
        },
      },
    }),
  );
  app.use(cookieParser());
  app.use(compressionMiddleware);

  const corsOrigins = getAllowedCorsOrigins(configService);

  app.enableCors({
    origin: (origin, callback) => {
      if (!origin || corsOrigins.has(origin)) {
        callback(null, true);
        return;
      }
      callback(new Error(`Origin ${origin} not allowed by CORS`), false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-CSRF-Token',
      'x-csrf-token',
      'Accept',
    ],
    optionsSuccessStatus: 204,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  const swaggerConfig = new DocumentBuilder()
    .setTitle('Sky Payment Company API')
    .setDescription(
      'Production-grade Authentication, RBAC, Session Management, and Audit Logs API',
    )
    .setVersion('1.0')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Enter JWT access token',
      },
      'bearer',
    )
    .addCookieAuth(
      'access_token',
      {
        type: 'apiKey',
        in: 'cookie',
        name: 'access_token',
        description: 'HTTP-only access token cookie',
      },
      'cookie',
    )
    .addApiKey(
      {
        type: 'apiKey',
        in: 'header',
        name: 'x-csrf-token',
        description: 'CSRF token matching csrf_token cookie for state-changing requests',
      },
      'csrf',
    )
    .build();

  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api/docs', app, document, {
    swaggerOptions: {
      persistAuthorization: true,
      withCredentials: true,
    },
  });

  await app.listen(configService.get<number>('PORT', 5000));

  const keepAliveUrl =
    configService.get<string>('KEEP_ALIVE_URL') ??
    configService.get<string>('RENDER_EXTERNAL_URL');
  const stopKeepAlive = startKeepAlive(keepAliveUrl);
  process.once('SIGTERM', stopKeepAlive);
  process.once('SIGINT', stopKeepAlive);
}
await bootstrap();
