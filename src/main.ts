import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { AppModule, ObserveInstrument } from './app.module.js';
import { compressionMiddleware } from './common/middleware/compression.middleware.js';
import { requestIdMiddleware } from './common/middleware/request-id.middleware.js';
import { RedisIoAdapter } from './common/adapters/redis-io.adapter.js';
import { getAllowedCorsOrigins } from './common/utils/cors-origins.util.js';
import { startKeepAlive } from './common/utils/keep-alive.util.js';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    instrument: ObserveInstrument,
  });
  app.enableShutdownHooks(['SIGTERM', 'SIGINT']);

  const configService = app.get(ConfigService);
  const isProduction = configService.get<string>('NODE_ENV') === 'production';
  app.disable('x-powered-by');

  const websocketAdapter = new RedisIoAdapter(app, configService);
  await websocketAdapter.connectToRedis();
  app.useWebSocketAdapter(websocketAdapter);

  // Configure trusted reverse proxy hops (defaults to 1 hop in production behind LB)
  const trustProxy = configService.get<string>(
    'TRUST_PROXY',
    isProduction ? '1' : 'false',
  );
  if (trustProxy === 'true') {
    app.set('trust proxy', 1);
  } else if (trustProxy !== 'false') {
    const hops = Number(trustProxy);
    app.set('trust proxy', Number.isNaN(hops) ? trustProxy : hops);
  } else {
    app.set('trust proxy', false);
  }

  app.use(requestIdMiddleware);
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      frameguard: { action: 'deny' },
      referrerPolicy: { policy: 'no-referrer' },
      hsts: isProduction
        ? { maxAge: 31536000, includeSubDomains: true }
        : false,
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
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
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
      'X-Request-Id',
      'Accept',
    ],
    exposedHeaders: ['X-Request-Id'],
    optionsSuccessStatus: 204,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  const swaggerEnabled =
    !isProduction || configService.get<string>('SWAGGER_ENABLED') === 'true';
  if (swaggerEnabled) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('AsthaPay API')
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
          description:
            'CSRF token matching csrf_token cookie for state-changing requests',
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
  }

  // Environment variables are strings. Convert PORT before calling listen so
  // Node binds a TCP port instead of treating a numeric string as a socket path.
  const configuredPort = configService.get<string | number>('PORT', 5000);
  const port = Number(configuredPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535');
  }

  const httpServer = await app.listen(port, '0.0.0.0');
  // Align Node HTTP keep-alive above standard 60s load-balancer idle timeouts
  httpServer.keepAliveTimeout = 65_000;
  httpServer.headersTimeout = 66_000;
  httpServer.requestTimeout = 30_000;
  httpServer.maxRequestsPerSocket = 1000;

  const keepAliveUrl =
    configService.get<string>('KEEP_ALIVE_URL') ??
    configService.get<string>('RENDER_EXTERNAL_URL');
  const stopKeepAlive = startKeepAlive(keepAliveUrl);
  process.once('SIGTERM', stopKeepAlive);
  process.once('SIGINT', stopKeepAlive);
}
void bootstrap().catch((err: unknown) => {
  console.error('Failed to start application:', err);
  process.exit(1);
});
