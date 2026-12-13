import {
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { Observable, tap } from 'rxjs';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface.js';
import {
  extractClientIp,
  extractDeviceInfo,
  extractUserAgent,
} from '../common/utils/request-metadata.util.js';
import { AuditLogsService } from './audit-logs.service.js';

interface RequestWithUser extends Request {
  user?: AuthenticatedUser;
}

const IGNORED_PATH_PREFIXES = [
  '/api/v1/health',
  '/api/docs',
  '/favicon.ico',
];

function resolveModuleFromPath(path: string): string {
  const clean = path.split('?')[0] ?? '';
  const match = /^\/api\/v\d+\/([^/]+)/i.exec(clean);
  return (match?.[1] ?? 'http').slice(0, 100);
}

/**
 * Records client IP address and User-Agent into audit_logs on every backend API hit
 * asynchronously so response latency is unaffected.
 */
@Injectable()
export class AuditRequestInterceptor implements NestInterceptor {
  constructor(private readonly auditLogsService: AuditLogsService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') {
      return next.handle();
    }

    const httpCtx = context.switchToHttp();
    const req = httpCtx.getRequest<RequestWithUser>();
    const res = httpCtx.getResponse<Response>();

    const method = (req.method ?? 'GET').toUpperCase();
    const rawUrl = req.originalUrl || req.url || '/';
    const cleanPath = rawUrl.split('?')[0] ?? '/';

    // Skip preflight OPTIONS, health checks, and GET reads on audit-logs itself (prevents self-logging loop)
    if (
      method === 'OPTIONS' ||
      IGNORED_PATH_PREFIXES.some((prefix) => cleanPath.startsWith(prefix)) ||
      (method === 'GET' && cleanPath.startsWith('/api/v1/audit-logs'))
    ) {
      return next.handle();
    }

    const startedAt = Date.now();
    const ipAddress = extractClientIp(req);
    const userAgent = extractUserAgent(req);
    const device = extractDeviceInfo(userAgent);
    const moduleName = resolveModuleFromPath(cleanPath);

    const recordHit = (statusCode: number) => {
      const durationMs = Date.now() - startedAt;
      const actorUserId = req.user?.id ?? null;

      void this.auditLogsService
        .record({
          actorUserId,
          action: `HTTP_${method}`,
          module: moduleName,
          description: `${method} ${cleanPath} (${statusCode})`,
          newValues: {
            method,
            path: cleanPath,
            statusCode,
            durationMs,
            device,
          },
          ipAddress,
          userAgent,
        })
        .catch(() => {
          // Never fail an API request if background audit logging encounters an error
        });
    };

    return next.handle().pipe(
      tap({
        next: () => recordHit(res.statusCode || 200),
        error: (err: { status?: number; getStatus?: () => number }) => {
          const status =
            typeof err?.getStatus === 'function'
              ? err.getStatus()
              : typeof err?.status === 'number'
                ? err.status
                : 500;
          recordHit(status);
        },
      }),
    );
  }
}
