import { getJwtSecret } from './jwt-secret.util.js';

describe('getJwtSecret', () => {
  it('accepts distinct, sufficiently long access and refresh keys', () => {
    const config = {
      getOrThrow: vi.fn(() => 'a'.repeat(48)),
      get: vi.fn(() => 'b'.repeat(48)),
    };

    expect(getJwtSecret(config as never, 'JWT_ACCESS_SECRET')).toBe('a'.repeat(48));
  });

  it('rejects short or example placeholder keys', () => {
    const config = {
      getOrThrow: vi.fn(() => 'replace-with-strong-access-secret'),
      get: vi.fn(() => 'different-refresh-secret-value-0123456789'),
    };

    expect(() => getJwtSecret(config as never, 'JWT_ACCESS_SECRET')).toThrow(
      'JWT_ACCESS_SECRET must be a unique, non-placeholder secret',
    );
  });

  it('rejects a key shared between access and refresh tokens', () => {
    const sameSecret = 'same-test-secret-0123456789abcdef0123456789';
    const config = {
      getOrThrow: vi.fn(() => sameSecret),
      get: vi.fn(() => sameSecret),
    };

    expect(() => getJwtSecret(config as never, 'JWT_ACCESS_SECRET')).toThrow(
      'JWT access and refresh secrets must be different',
    );
  });
});
