import { ServiceUnavailableException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { DataSource } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import type { RedisCacheService } from '../redis/redis-cache.service.js';
import { HealthController } from './health.controller.js';

function makeController(opts?: {
  dbOk?: boolean;
  redisOk?: boolean;
  redisUrl?: string;
  redisRequired?: string;
}) {
  const dataSource = {
    query: vi.fn(async () => {
      if (opts?.dbOk === false) throw new Error('DB down');
      return [{ '?column?': 1 }];
    }),
  } as unknown as DataSource;

  const redisCache = {
    isHealthy: vi.fn(async () => opts?.redisOk ?? true),
  } as unknown as RedisCacheService;

  const configService = {
    get: vi.fn((key: string) => {
      if (key === 'REDIS_URL') return opts?.redisUrl;
      if (key === 'REDIS_REQUIRED') return opts?.redisRequired;
      return undefined;
    }),
  } as unknown as ConfigService;

  return new HealthController(dataSource, redisCache, configService);
}

describe('HealthController', () => {
  it('returns live status and uptime', () => {
    const controller = makeController();
    const res = controller.live();
    expect(res.status).toBe('ok');
    expect(typeof res.uptimeSeconds).toBe('number');
  });

  it('passes readiness when DB is up and Redis is optional', async () => {
    const controller = makeController({ dbOk: true, redisOk: false });
    await expect(controller.ready()).resolves.toEqual({
      status: 'ok',
      database: 'up',
      redis: 'optional',
    });
  });

  it('fails readiness when REDIS_URL is configured and Redis is unhealthy', async () => {
    const controller = makeController({
      dbOk: true,
      redisOk: false,
      redisUrl: 'redis://localhost:6379',
    });
    await expect(controller.ready()).rejects.toThrow(ServiceUnavailableException);
  });

  it('immediately fails readiness with 503 when draining on shutdown', async () => {
    const controller = makeController({ dbOk: true, redisOk: true });
    controller.beforeApplicationShutdown();
    await expect(controller.ready()).rejects.toThrow(ServiceUnavailableException);
  });
});
