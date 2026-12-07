import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';

@Injectable()
export class RedisCacheService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisCacheService.name);
  private readonly client: Redis | null = null;
  private readonly defaultTtlSeconds: number;
  private hasLoggedError = false;

  constructor(private readonly configService: ConfigService) {
    this.defaultTtlSeconds = Number(
      this.configService.get<string>('REDIS_CACHE_TTL_SECONDS', '300'),
    );
    const redisUrl = this.configService.get<string>('REDIS_URL');
    const isTestEnv = this.configService.get<string>('NODE_ENV') === 'test';

    if (redisUrl && !isTestEnv) {
      this.client = new Redis(redisUrl, {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        retryStrategy: (times) => (times > 3 ? null : Math.min(times * 200, 1000)),
      });

      this.client.on('error', (err) => {
        if (!this.hasLoggedError) {
          this.logger.warn(
            `Redis unavailable (${err.message}); falling back to database queries`,
          );
          this.hasLoggedError = true;
        }
      });

      this.client.on('ready', () => {
        this.hasLoggedError = false;
        this.logger.log('Connected to Redis cache');
      });
    }
  }

  private async ensureConnected(): Promise<Redis | null> {
    if (!this.client) {
      return null;
    }
    if (this.client.status === 'wait') {
      try {
        await this.client.connect();
      } catch {
        return null;
      }
    }
    return this.client.status === 'ready' ? this.client : null;
  }

  async get<T>(key: string): Promise<T | null> {
    const redis = await this.ensureConnected();
    if (!redis) return null;
    try {
      const raw = await redis.get(key);
      if (raw === null) return null;
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  async set(
    key: string,
    value: unknown,
    ttlSeconds = this.defaultTtlSeconds,
  ): Promise<void> {
    const redis = await this.ensureConnected();
    if (!redis) return;
    try {
      const payload = JSON.stringify(value);
      if (ttlSeconds > 0) {
        await redis.set(key, payload, 'EX', ttlSeconds);
      } else {
        await redis.set(key, payload);
      }
    } catch {
      // Graceful fallback
    }
  }

  async del(...keys: string[]): Promise<void> {
    if (keys.length === 0) return;
    const redis = await this.ensureConnected();
    if (!redis) return;
    try {
      await redis.del(...keys);
    } catch {
      // Graceful fallback
    }
  }

  async delByPattern(pattern: string): Promise<void> {
    const redis = await this.ensureConnected();
    if (!redis) return;
    try {
      let cursor = '0';
      do {
        const [nextCursor, keys] = await redis.scan(
          cursor,
          'MATCH',
          pattern,
          'COUNT',
          100,
        );
        cursor = nextCursor;
        if (keys.length > 0) {
          await redis.del(...keys);
        }
      } while (cursor !== '0');
    } catch {
      // Graceful fallback
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client) {
      try {
        await this.client.quit();
      } catch {
        this.client.disconnect();
      }
    }
  }
}
