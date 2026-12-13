import { describe, expect, it } from 'vitest';
import { getAllowedCorsOrigins } from './cors-origins.util.js';

describe('getAllowedCorsOrigins', () => {
  it('uses only the explicitly configured origins in production', () => {
    const config = {
      get: (key: string, fallback?: string) =>
        key === 'NODE_ENV'
          ? 'production'
          : key === 'CORS_ORIGINS'
            ? 'https://portal.example.com'
            : fallback,
    };

    expect(getAllowedCorsOrigins(config as never)).toEqual(
      new Set(['https://portal.example.com']),
    );
  });

  it('allows local frontend origins as the non-production default', () => {
    const config = { get: (key: string, fallback?: string) => fallback };

    expect(getAllowedCorsOrigins(config as never)).toEqual(
      new Set([
        'http://localhost:3000',
        'http://127.0.0.1:3000',
        'http://localhost:3001',
        'http://127.0.0.1:3001',
      ]),
    );
  });
});
