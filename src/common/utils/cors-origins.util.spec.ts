import { describe, expect, it } from 'vitest';
import { getAllowedCorsOrigins } from './cors-origins.util.js';

describe('getAllowedCorsOrigins', () => {
  it('uses the configured production origins as an exact HTTPS allowlist', () => {
    const config = {
      get: (key: string, fallback?: string) =>
        key === 'NODE_ENV'
          ? 'production'
          : key === 'CORS_ORIGINS'
            ? 'https://portal.example.com'
            : fallback,
    };

    const origins = getAllowedCorsOrigins(config as never);
    expect(origins.has('https://portal.example.com')).toBe(true);
    expect(origins.has('https://www.skypayment.site')).toBe(false);
    expect(origins.has('http://portal.example.com')).toBe(false);
  });

  it('rejects HTTP and malformed origins in production', () => {
    const config = {
      get: (key: string) =>
        key === 'NODE_ENV'
          ? 'production'
          : 'http://portal.example.com,not-an-origin,https://valid.example.com',
    };

    const origins = getAllowedCorsOrigins(config as never);
    expect([...origins]).toEqual(['https://valid.example.com']);
  });

  it('allows local frontend origins and production origins as the non-production default', () => {
    const config = { get: (_key: string) => undefined };
    const origins = getAllowedCorsOrigins(config as never);

    expect(origins.has('http://localhost:3000')).toBe(true);
    expect(origins.has('http://127.0.0.1:3000')).toBe(true);
    expect(origins.has('https://www.asthapay.site')).toBe(true);
    expect(origins.has('http://asthapay.site')).toBe(false);
  });
});
