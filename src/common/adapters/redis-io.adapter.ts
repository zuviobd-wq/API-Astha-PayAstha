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
    const redisUrl = this.config.get<string>('REDIS_URL');
    if (!redisUrl) {
      if (this.config.get<string>('NODE_ENV') === 'production') {
        throw new Error('REDIS_URL is required for production WebSocket instances');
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
      throw error;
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
      maxRetriesPerRequest: null,
      retryStrategy: (attempt) => Math.min(attempt * 250, 5000),
    });
    client.on('error', () => {
      this.adapterLogger.warn('Socket.IO Redis adapter connection error');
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
