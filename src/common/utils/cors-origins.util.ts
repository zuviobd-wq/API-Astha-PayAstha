import type { ConfigService } from '@nestjs/config';

const DEVELOPMENT_ORIGINS = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:3001',
  'http://127.0.0.1:3001',
];

export function getAllowedCorsOrigins(config: ConfigService): Set<string> {
  const fallback =
    config.get<string>('NODE_ENV') === 'production'
      ? ''
      : DEVELOPMENT_ORIGINS.join(',');
  return new Set(
    (config.get<string>('CORS_ORIGINS', fallback) ?? '')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
  );
}
