import { DataSource } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import { HealthController } from './health.controller.js';

describe('HealthController', () => {
  it('reports liveness without checking dependencies', () => {
    const dataSource = { query: vi.fn() };
    const redisCache = { isHealthy: vi.fn() };
    const controller = new HealthController(
      dataSource as unknown as DataSource,
      redisCache as never,
    );

    expect(controller.live()).toEqual({ status: 'ok' });
    expect(dataSource.query).not.toHaveBeenCalled();
    expect(redisCache.isHealthy).not.toHaveBeenCalled();
  });

  it('reports readiness only when PostgreSQL and Redis both respond', async () => {
    const dataSource = {
      query: vi.fn().mockResolvedValue([{ '?column?': 1 }]),
    };
    const redisCache = { isHealthy: vi.fn().mockResolvedValue(true) };
    const controller = new HealthController(
      dataSource as unknown as DataSource,
      redisCache as never,
    );

    await expect(controller.ready()).resolves.toEqual({ status: 'ok' });

    redisCache.isHealthy.mockResolvedValue(false);
    await expect(controller.ready()).rejects.toThrow(
      'Application is not ready',
    );
  });
});
