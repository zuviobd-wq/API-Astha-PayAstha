import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';
import { getAllowedCorsOrigins } from '../utils/cors-origins.util.js';
import { timingSafeEqualHex } from '../utils/request-metadata.util.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly configService: ConfigService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();

    if (SAFE_METHODS.has(request.method.toUpperCase())) {
      return true;
    }

    // Validate Origin/Referer against trusted CORS_ORIGINS if present
    const allowedOrigins = getAllowedCorsOrigins(this.configService);

    const origin = request.headers.origin;
    if (origin && !allowedOrigins.has(origin)) {
      throw new ForbiddenException('Untrusted request origin');
    }

    if (!origin && typeof request.headers.referer === 'string') {
      try {
        const refererOrigin = new URL(request.headers.referer).origin;
        if (!allowedOrigins.has(refererOrigin)) {
          throw new ForbiddenException('Untrusted request referer');
        }
      } catch (err) {
        if (err instanceof ForbiddenException) throw err;
        throw new ForbiddenException('Malformed request referer');
      }
    }

    // If request uses Authorization: Bearer token without auth cookies, CSRF does not apply
    const hasBearerHeader =
      typeof request.headers.authorization === 'string' &&
      request.headers.authorization.startsWith('Bearer ');
    const cookies = (request.cookies ?? {}) as Record<string, string | undefined>;
    const hasAuthCookie = Boolean(cookies['access_token'] || cookies['refresh_token']);

    if (!hasAuthCookie || hasBearerHeader) {
      return true;
    }

    // Public endpoints (e.g., login, forgot-password) that don't depend on an existing
    // authenticated session are exempt, except refresh which uses the refresh_token cookie.
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const isRefreshEndpoint = request.path.endsWith('/auth/refresh');
    if (isPublic && !isRefreshEndpoint) {
      return true;
    }

    const csrfCookie = cookies['csrf_token'];
    const csrfHeader = request.headers['x-csrf-token'];

    if (
      !csrfCookie ||
      typeof csrfHeader !== 'string' ||
      !timingSafeEqualHex(csrfCookie, csrfHeader)
    ) {
      throw new ForbiddenException('Invalid or missing CSRF token');
    }

    return true;
  }
}
