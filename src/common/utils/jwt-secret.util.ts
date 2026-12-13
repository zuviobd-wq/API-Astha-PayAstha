import { ConfigService } from '@nestjs/config';

const SECRET_MIN_BYTES = 32;

export function getJwtSecret(
  config: ConfigService,
  secretKey: 'JWT_ACCESS_SECRET' | 'JWT_REFRESH_SECRET',
): string {
  const secret = config.getOrThrow<string>(secretKey);
  if (
    Buffer.byteLength(secret, 'utf8') < SECRET_MIN_BYTES ||
    /replace-with|change-me|your[-_ ]*secret/i.test(secret)
  ) {
    throw new Error(
      `${secretKey} must be a unique, non-placeholder secret of at least ${SECRET_MIN_BYTES} bytes.`,
    );
  }

  const otherKey =
    secretKey === 'JWT_ACCESS_SECRET'
      ? 'JWT_REFRESH_SECRET'
      : 'JWT_ACCESS_SECRET';
  const otherSecret = config.get<string>(otherKey);
  if (otherSecret && secret === otherSecret) {
    throw new Error('JWT access and refresh secrets must be different.');
  }

  return secret;
}
