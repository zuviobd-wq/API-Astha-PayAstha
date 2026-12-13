import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../common/decorators/public.decorator.js';
import { RedisCacheService } from '../redis/redis-cache.service.js';

@Controller('health')
export class HealthController {
  constructor(
    private readonly dataSource: DataSource,
    private readonly redisCache: RedisCacheService,
  ) {}

  @Public()
  @SkipThrottle()
  @Get('live')
  @HttpCode(HttpStatus.OK)
  live() {
    return { status: 'ok' };
  }

  @Public()
  @SkipThrottle()
  @Get('ready')
  async ready() {
    const databaseReady = await this.checkDatabase();
    const redisReady = await this.redisCache.isHealthy();
    const ready = databaseReady && redisReady;
    if (!ready) {
      throw new ServiceUnavailableException('Application is not ready');
    }
    return { status: 'ok' };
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
