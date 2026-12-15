import { randomBytes } from 'node:crypto';
import { argon2Verify, argon2id } from 'hash-wasm';

const ARGON2ID_PARAMS = {
  parallelism: 1,
  iterations: 3,
  memorySize: 65536,
  hashLength: 32,
  outputType: 'encoded' as const,
};

/**
 * Hashes a plaintext password using pure-WASM Argon2id (PHC string format),
 * avoiding native GLIBC-bound `.node` prebuilds across heterogeneous Linux hosts.
 */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return argon2id({
    password,
    salt,
    ...ARGON2ID_PARAMS,
  });
}

/**
 * Verifies a plaintext password against an encoded Argon2 PHC hash string.
 */
export async function verifyPassword(
  hash: string,
  password: string,
): Promise<boolean> {
  if (!hash) {
    return false;
  }
  try {
    return await argon2Verify({ password, hash });
  } catch {
    return false;
  }
}
