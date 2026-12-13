import { Logger } from '@nestjs/common';
import type { INestApplicationContext } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createAdapter } from '@socket.io/redis-adapter';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { Redis } from 'ioredis';
import type { Server, ServerOptions } from 'socket.io';

export class RedisIoAdapter extends IoAdapter {
  private readonly adapterLogger = new Logger(RedisIoAdapter.name);
  private pubClient: Redis | null = null;
  private subClient: Redis | null = null;
  private adapterFactory: ReturnType<typeof createAdapter> | null = null;

  constructor(
    app: INestApplicationContext,
    private readonly config: ConfigService,
  ) {
    super(app);
  }

  async connectToRedis(): Promise<void> {
    const redisUrl = this.config.get<string>('REDIS_URL')?.trim();
    const redisRequired = this.config.get<string>('REDIS_REQUIRED') === 'true';
    if (!redisUrl) {
      if (redisRequired) {
        throw new Error('REDIS_URL is required when REDIS_REQUIRED=true');
      }
      this.adapterLogger.warn('REDIS_URL is unset; WebSocket delivery is local to this process');
      return;
    }

    this.pubClient = this.createRedisClient(redisUrl);
    this.subClient = this.pubClient.duplicate();
    this.subClient.on('error', () => undefined);
    try {
      await Promise.all([this.pubClient.connect(), this.subClient.connect()]);
      await Promise.all([this.pubClient.ping(), this.subClient.ping()]);
      this.adapterFactory = createAdapter(this.pubClient, this.subClient);
      this.adapterLogger.log('Socket.IO Redis adapter connected');
    } catch (error) {
      await Promise.all([this.closeRedisClient(this.pubClient), this.closeRedisClient(this.subClient)]);
      this.pubClient = null;
      this.subClient = null;
      this.adapterFactory = null;
      const reason = error instanceof Error ? error.message : String(error);
      if (redisRequired) {
        throw error;
      }
      this.adapterLogger.warn(
        `Redis connection failed (${reason}); falling back to local in-memory WebSocket adapter`,
      );
    }
  }

  override createIOServer(
    port: number | undefined,
    options?: ServerOptions,
  ): Server {
    const server = super.createIOServer(port, options);
    if (this.adapterFactory) {
      server.adapter(this.adapterFactory);
    }
    return server;
  }

  override async close(server: Server): Promise<void> {
    try {
      await super.close(server);
    } finally {
      await Promise.all([this.closeRedisClient(this.pubClient), this.closeRedisClient(this.subClient)]);
      this.pubClient = null;
      this.subClient = null;
      this.adapterFactory = null;
    }
  }

  private createRedisClient(url: string): Redis {
    const client = new Redis(url, {
      lazyConnect: true,
      connectTimeout: 5000,
      maxRetriesPerRequest: null,
      retryStrategy: (attempt) => (attempt > 3 ? null : Math.min(attempt * 300, 1500)),
    });
    client.on('error', (err) => {
      this.adapterLogger.warn(
        `Socket.IO Redis adapter connection error: ${err instanceof Error ? err.message : 'unknown error'}`,
      );
    });
    return client;
  }

  private async closeRedisClient(client: Redis | null): Promise<void> {
    if (!client || client.status === 'end') return;
    try {
      await client.quit();
    } catch {
      client.disconnect();
    }
  }
}
