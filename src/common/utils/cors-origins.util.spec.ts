import { describe, expect, it } from 'vitest';
import { getAllowedCorsOrigins } from './cors-origins.util.js';

describe('getAllowedCorsOrigins', () => {
  it('includes production origins alongside configured origins in production', () => {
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
    expect(origins.has('https://www.asthapay.site')).toBe(true);
    expect(origins.has('https://asthapay.site')).toBe(true);
    expect(origins.has('http://asthapay.site')).toBe(true);
  });

  it('allows local frontend origins and production origins as the non-production default', () => {
    const config = { get: (key: string, fallback?: string) => fallback };
    const origins = getAllowedCorsOrigins(config as never);

    expect(origins.has('http://localhost:3000')).toBe(true);
    expect(origins.has('http://127.0.0.1:3000')).toBe(true);
    expect(origins.has('http://asthapay.site')).toBe(true);
    expect(origins.has('https://www.asthapay.site')).toBe(true);
  });
});
