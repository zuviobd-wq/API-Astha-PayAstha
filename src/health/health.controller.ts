import {
  BeforeApplicationShutdown,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../common/decorators/public.decorator.js';
import { RedisCacheService } from '../redis/redis-cache.service.js';

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    timer.unref();
    promise
      .then((value) => {
        clearTimeout(timer);
        resolve(value);
      })
      .catch(() => {
        clearTimeout(timer);
        resolve(fallback);
      });
  });
}

@Controller('health')
export class HealthController implements BeforeApplicationShutdown {
  private draining = false;

  constructor(
    private readonly dataSource: DataSource,
    private readonly redisCache: RedisCacheService,
    private readonly configService: ConfigService,
  ) {}

  beforeApplicationShutdown(): void {
    this.draining = true;
  }

  @Public()
  @SkipThrottle()
  @Get('live')
  @HttpCode(HttpStatus.OK)
  live() {
    return {
      status: 'ok',
      uptimeSeconds: Math.floor(process.uptime()),
    };
  }

  @Public()
  @SkipThrottle()
  @Get('ready')
  async ready() {
    if (this.draining) {
      throw new ServiceUnavailableException('Instance is draining');
    }

    const databaseReady = await withTimeout(this.checkDatabase(), 2500, false);
    const redisRequired =
      this.configService.get<string>('REDIS_REQUIRED') === 'true' ||
      Boolean(this.configService.get<string>('REDIS_URL')?.trim());
    const redisReady = redisRequired
      ? await withTimeout(this.redisCache.isHealthy(), 2500, false)
      : true;

    if (!databaseReady || !redisReady) {
      throw new ServiceUnavailableException('Application is not ready');
    }
    return {
      status: 'ok',
      database: 'up',
      redis: redisRequired ? 'up' : 'optional',
    };
  }

  private async checkDatabase(): Promise<boolean> {
    try {
      await this.dataSource.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }
}
