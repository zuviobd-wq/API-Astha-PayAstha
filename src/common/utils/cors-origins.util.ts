import type { ConfigService } from '@nestjs/config';

const DEVELOPMENT_ORIGINS = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:3001',
  'http://127.0.0.1:3001',
];

const PRODUCTION_ORIGINS = [
  'https://www.asthapay.site',
  'https://asthapay.site',
];

export function getAllowedCorsOrigins(config: ConfigService): Set<string> {
  const isProd = config.get<string>('NODE_ENV') === 'production';
  const defaults = isProd
    ? PRODUCTION_ORIGINS
    : [...DEVELOPMENT_ORIGINS, ...PRODUCTION_ORIGINS];
  const configuredValue = config.get<string>('CORS_ORIGINS');
  const configured = (configuredValue?.trim()
    ? configuredValue
    : defaults.join(','))
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter((origin) => {
      if (!origin) return false;
      try {
        const parsed = new URL(origin);
        return (
          parsed.origin === origin &&
          (!isProd || parsed.protocol === 'https:')
        );
      } catch {
        return false;
      }
    });

  // An explicit production allowlist replaces defaults so operators can remove
  // origins that are no longer controlled. Never permit plain HTTP in production.
  return new Set(configured);
}
