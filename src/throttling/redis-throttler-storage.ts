import {
  Injectable,
  OnModuleDestroy,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ThrottlerStorageService } from '@nestjs/throttler';
import type { ThrottlerStorage } from '@nestjs/throttler';
import { Redis } from 'ioredis';

const INCREMENT_SCRIPT = `
local blocked = redis.call('PTTL', KEYS[2])
local count = redis.call('GET', KEYS[1])
if blocked > 0 then
  return { tonumber(count) or 0, redis.call('PTTL', KEYS[1]), 1, blocked }
end
if count and tonumber(count) > tonumber(ARGV[2]) then
  if tonumber(ARGV[3]) > 0 then
    redis.call('DEL', KEYS[1])
    count = nil
  else
    return { tonumber(count), redis.call('PTTL', KEYS[1]), 1, 0 }
  end
end
count = redis.call('INCR', KEYS[1])
if count == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local isBlocked = 0
local blockTtl = 0
if count > tonumber(ARGV[2]) then
  isBlocked = 1
  if tonumber(ARGV[3]) > 0 then
    redis.call('SET', KEYS[2], '1', 'PX', ARGV[3])
    blockTtl = tonumber(ARGV[3])
  end
end
return { count, redis.call('PTTL', KEYS[1]), isBlocked, blockTtl }
`;

@Injectable()
export class RedisThrottlerStorage
  implements ThrottlerStorage, OnModuleDestroy
{
  private readonly redis: Redis | null;
  private readonly fallback: ThrottlerStorageService | null;

  constructor(config: ConfigService) {
    const redisUrl = config.get<string>('REDIS_URL');
    if (!redisUrl) {
      if (config.get<string>('NODE_ENV') === 'production') {
        throw new Error('REDIS_URL is required in production');
      }
      this.redis = null;
      this.fallback = new ThrottlerStorageService();
      return;
    }

    this.redis = new Redis(redisUrl, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      retryStrategy: (attempt) => Math.min(attempt * 200, 5000),
    });
    this.fallback = null;
    this.redis.on('error', () => undefined);
  }

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ) {
    if (!this.redis) {
      return this.fallback!.increment(key, ttl, limit, blockDuration, throttlerName);
    }

    try {
      if (this.redis.status === 'wait') await this.redis.connect();
      const redisKey = `api:throttle:${throttlerName}:${key}`;
      const [totalHits, ttlRemaining, blocked, blockTtl] = (await this.redis.eval(
        INCREMENT_SCRIPT,
        2,
        `${redisKey}:hits`,
        `${redisKey}:blocked`,
        String(Math.max(1, ttl)),
        String(Math.max(1, limit)),
        String(Math.max(0, blockDuration)),
      )) as [number, number, number, number];

      return {
        totalHits: Number(totalHits),
        timeToExpire: Math.max(0, Math.ceil(Number(ttlRemaining) / 1000)),
        isBlocked: Number(blocked) === 1,
        timeToBlockExpire: Math.max(0, Math.ceil(Number(blockTtl) / 1000)),
      };
    } catch {
      // Failing closed prevents each API instance from silently receiving its
      // own weaker rate limit when the shared store is unavailable.
      throw new ServiceUnavailableException('Request protection is temporarily unavailable');
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.fallback?.onApplicationShutdown();
    if (this.redis && this.redis.status !== 'end') {
      try {
        await this.redis.quit();
      } catch {
        this.redis.disconnect();
      }
    }
  }
}
