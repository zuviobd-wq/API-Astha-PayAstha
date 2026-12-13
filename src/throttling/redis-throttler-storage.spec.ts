import { describe, expect, it } from 'vitest';
import { RedisThrottlerStorage } from './redis-throttler-storage.js';

function config(values: Record<string, string>) {
  return {
    get: (key: string) => values[key],
  } as never;
}

describe('RedisThrottlerStorage', () => {
  it('uses process-local throttling only outside production when Redis is unset', async () => {
    const storage = new RedisThrottlerStorage(config({ NODE_ENV: 'test' }));

    const first = await storage.increment('route-ip', 60_000, 1, 60_000, 'default');
    const second = await storage.increment('route-ip', 60_000, 1, 60_000, 'default');

    expect(first.isBlocked).toBe(false);
    expect(second.isBlocked).toBe(true);
    await storage.onModuleDestroy();
  });

  it('requires Redis in production', () => {
    expect(
      () => new RedisThrottlerStorage(config({ NODE_ENV: 'production' })),
    ).toThrow('REDIS_URL is required in production');
  });
});
