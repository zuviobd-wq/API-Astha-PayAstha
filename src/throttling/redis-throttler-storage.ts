import {
  Injectable,
  Logger,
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
  private readonly logger = new Logger(RedisThrottlerStorage.name);
  private readonly redis: Redis | null;
  private readonly fallback: ThrottlerStorageService;
  private readonly redisRequired: boolean;
  private loggedFallbackWarning = false;

  constructor(config: ConfigService) {
    this.fallback = new ThrottlerStorageService();
    this.redisRequired = config.get<string>('REDIS_REQUIRED') === 'true';
    const redisUrl = config.get<string>('REDIS_URL')?.trim();
    if (!redisUrl) {
      if (this.redisRequired) {
        throw new Error('REDIS_URL is required when REDIS_REQUIRED=true');
      }
      this.logger.warn('REDIS_URL is unset; using in-memory rate-limit storage');
      this.redis = null;
      return;
    }

    this.redis = new Redis(redisUrl, {
      lazyConnect: true,
      connectTimeout: 3000,
      maxRetriesPerRequest: 1,
      retryStrategy: (attempt) => (attempt > 3 ? null : Math.min(attempt * 200, 1500)),
    });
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
      return this.fallback.increment(key, ttl, limit, blockDuration, throttlerName);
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
    } catch (error) {
      if (this.redisRequired) {
        throw new ServiceUnavailableException('Request protection is temporarily unavailable');
      }
      if (!this.loggedFallbackWarning) {
        this.loggedFallbackWarning = true;
        this.logger.warn(
          `Redis throttler unavailable (${error instanceof Error ? error.message : 'connection failed'}); falling back to in-memory rate-limit storage`,
        );
      }
      return this.fallback.increment(key, ttl, limit, blockDuration, throttlerName);
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.fallback.onApplicationShutdown();
    if (this.redis && this.redis.status !== 'end') {
      try {
        await this.redis.quit();
      } catch {
        this.redis.disconnect();
      }
    }
  }
}
