import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';

const MAX_MEMORY_CACHE_ENTRIES = 500;

interface MemoryCacheEntry {
  payload: string;
  expiresAt: number;
}

function globToRegExp(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`);
}

@Injectable()
export class RedisCacheService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisCacheService.name);
  private readonly client: Redis | null = null;
  private readonly defaultTtlSeconds: number;
  private readonly allowMemoryFallback: boolean;
  private readonly memoryCache = new Map<string, MemoryCacheEntry>();
  private hasLoggedError = false;

  constructor(private readonly configService: ConfigService) {
    this.defaultTtlSeconds = Number(
      this.configService.get<string>('REDIS_CACHE_TTL_SECONDS', '300'),
    );
    this.allowMemoryFallback =
      this.configService.get<string>('NODE_ENV') !== 'production';
    const redisUrl = this.configService.get<string>('REDIS_URL');
    const isTestEnv = this.configService.get<string>('NODE_ENV') === 'test';

    if (redisUrl && !isTestEnv) {
      this.client = new Redis(redisUrl, {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        retryStrategy: (times) => Math.min(times * 200, 5000),
      });

      this.client.on('error', (err) => {
        if (!this.hasLoggedError) {
          this.logger.warn(
            `Redis unavailable (${err.message}); using bounded in-memory L1 cache fallback`,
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

  private getFromMemory<T>(key: string): T | null {
    const entry = this.memoryCache.get(key);
    if (!entry) return null;
    if (entry.expiresAt > 0 && Date.now() > entry.expiresAt) {
      this.memoryCache.delete(key);
      return null;
    }
    try {
      return JSON.parse(entry.payload) as T;
    } catch {
      this.memoryCache.delete(key);
      return null;
    }
  }

  private setInMemory(key: string, payload: string, ttlSeconds: number): void {
    if (this.memoryCache.size >= MAX_MEMORY_CACHE_ENTRIES && !this.memoryCache.has(key)) {
      const oldestKey = this.memoryCache.keys().next().value;
      if (oldestKey !== undefined) {
        this.memoryCache.delete(oldestKey);
      }
    }
    this.memoryCache.set(key, {
      payload,
      expiresAt: ttlSeconds > 0 ? Date.now() + ttlSeconds * 1000 : 0,
    });
  }

  async get<T>(key: string): Promise<T | null> {
    const redis = await this.ensureConnected();
    if (!redis) {
      return this.allowMemoryFallback ? this.getFromMemory<T>(key) : null;
    }
    try {
      const raw = await redis.get(key);
      if (raw === null) return null;
      return JSON.parse(raw) as T;
    } catch {
      return this.allowMemoryFallback ? this.getFromMemory<T>(key) : null;
    }
  }

  async set(
    key: string,
    value: unknown,
    ttlSeconds = this.defaultTtlSeconds,
  ): Promise<void> {
    let payload: string;
    try {
      payload = JSON.stringify(value);
    } catch {
      return;
    }

    const redis = await this.ensureConnected();
    if (!redis) {
      if (this.allowMemoryFallback) {
        this.setInMemory(key, payload, ttlSeconds);
      }
      return;
    }
    try {
      if (ttlSeconds > 0) {
        await redis.set(key, payload, 'EX', ttlSeconds);
      } else {
        await redis.set(key, payload);
      }
    } catch {
      if (this.allowMemoryFallback) {
        this.setInMemory(key, payload, ttlSeconds);
      }
    }
  }

  async getOrSet<T>(
    key: string,
    fetcher: () => Promise<T>,
    ttlSeconds = this.defaultTtlSeconds,
  ): Promise<T> {
    const cached = await this.get<T>(key);
    if (cached !== null) return cached;
    const fresh = await fetcher();
    await this.set(key, fresh, ttlSeconds);
    return fresh;
  }

  async isHealthy(): Promise<boolean> {
    const redis = await this.ensureConnected();
    if (!redis) return false;
    try {
      return (await redis.ping()) === 'PONG';
    } catch {
      return false;
    }
  }

  async del(...keys: string[]): Promise<void> {
    if (keys.length === 0) return;
    for (const key of keys) {
      this.memoryCache.delete(key);
    }
    const redis = await this.ensureConnected();
    if (!redis) return;
    try {
      await redis.del(...keys);
    } catch {
      // Graceful fallback
    }
  }

  async delByPattern(pattern: string): Promise<void> {
    const regex = globToRegExp(pattern);
    for (const key of this.memoryCache.keys()) {
      if (regex.test(key)) {
        this.memoryCache.delete(key);
      }
    }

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
    this.memoryCache.clear();
    if (this.client && this.client.status !== 'end') {
      try {
        await this.client.quit();
      } catch {
        this.client.disconnect();
      }
    }
  }
}
