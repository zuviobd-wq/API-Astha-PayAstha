import type { ConfigService } from '@nestjs/config';

const DEVELOPMENT_ORIGINS = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:3001',
  'http://127.0.0.1:3001',
];

const PRODUCTION_ORIGINS = [
  'https://www.skypayment.site',
  'https://skypayment.site',
  'http://www.skypayment.site',
  'http://skypayment.site',
  'https://sky-payment-company-frontend.vercel.app',
  'http://sky-payment-company-frontend.vercel.app',
];

export function getAllowedCorsOrigins(config: ConfigService): Set<string> {
  const isProd = config.get<string>('NODE_ENV') === 'production';
  const fallback = isProd
    ? PRODUCTION_ORIGINS.join(',')
    : [...DEVELOPMENT_ORIGINS, ...PRODUCTION_ORIGINS].join(',');
  const configured = (config.get<string>('CORS_ORIGINS', fallback) ?? '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  return new Set([...PRODUCTION_ORIGINS, ...configured]);
}
