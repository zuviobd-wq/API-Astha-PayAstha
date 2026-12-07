import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, MoreThan, Repository } from 'typeorm';
import { RedisCacheService } from '../redis/redis-cache.service.js';
import { RefreshSession } from './entities/refresh-session.entity.js';

export interface CreateSessionInput {
  userId: number;
  sessionId: string;
  tokenHash: string;
  ipAddress: string | null;
  userAgent: string | null;
  deviceInfo: string | null;
  expiresAt: Date;
}

@Injectable()
export class SessionsService {
  constructor(
    @InjectRepository(RefreshSession)
    private readonly sessionRepo: Repository<RefreshSession>,
    private readonly dataSource: DataSource,
    private readonly redisCache: RedisCacheService,
  ) {}

  private sessionActiveCacheKey(sessionId: string): string {
    return `session:active:${sessionId}`;
  }

  async createSession(input: CreateSessionInput): Promise<RefreshSession> {
    const session = this.sessionRepo.create({
      userId: input.userId,
      sessionId: input.sessionId,
      tokenHash: input.tokenHash,
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
      deviceInfo: input.deviceInfo,
      expiresAt: input.expiresAt,
      lastUsedAt: new Date(),
    });
    const saved = await this.sessionRepo.save(session);
    await this.redisCache.set(this.sessionActiveCacheKey(input.sessionId), true);
    return saved;
  }

  async findBySessionId(sessionId: string): Promise<RefreshSession | null> {
    return this.sessionRepo.findOne({ where: { sessionId } });
  }

  async isSessionActive(sessionId: string): Promise<boolean> {
    const cacheKey = this.sessionActiveCacheKey(sessionId);
    const cached = await this.redisCache.get<boolean>(cacheKey);
    if (cached === true) {
      return true;
    }

    const count = await this.sessionRepo.count({
      where: {
        sessionId,
        revokedAt: IsNull(),
        expiresAt: MoreThan(new Date()),
      },
    });
    const active = count > 0;
    if (active) {
      await this.redisCache.set(cacheKey, true);
    }
    return active;
  }

  async rotateSession(
    oldSessionId: string,
    nextSession: CreateSessionInput,
  ): Promise<RefreshSession> {
    const saved = await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(RefreshSession);
      await repo.update(
        { sessionId: oldSessionId, revokedAt: IsNull() },
        {
          revokedAt: new Date(),
          lastUsedAt: new Date(),
          replacedBySessionId: nextSession.sessionId,
        },
      );

      const created = repo.create({
        userId: nextSession.userId,
        sessionId: nextSession.sessionId,
        tokenHash: nextSession.tokenHash,
        ipAddress: nextSession.ipAddress,
        userAgent: nextSession.userAgent,
        deviceInfo: nextSession.deviceInfo,
        expiresAt: nextSession.expiresAt,
        lastUsedAt: new Date(),
      });
      return repo.save(created);
    });

    await Promise.all([
      this.redisCache.del(this.sessionActiveCacheKey(oldSessionId)),
      this.redisCache.set(
        this.sessionActiveCacheKey(nextSession.sessionId),
        true,
      ),
    ]);

    return saved;
  }

  async revokeSession(sessionId: string): Promise<void> {
    await this.sessionRepo.update(
      { sessionId, revokedAt: IsNull() },
      { revokedAt: new Date() },
    );
    await this.redisCache.del(this.sessionActiveCacheKey(sessionId));
  }

  async revokeAllUserSessions(userId: number): Promise<void> {
    const activeSessions = await this.sessionRepo.find({
      where: { userId, revokedAt: IsNull() },
      select: ['sessionId'],
    });
    await this.sessionRepo.update(
      { userId, revokedAt: IsNull() },
      { revokedAt: new Date() },
    );
    if (activeSessions.length > 0) {
      await this.redisCache.del(
        ...activeSessions.map((s) => this.sessionActiveCacheKey(s.sessionId)),
      );
    }
  }

  async getUserActiveSessions(userId: number) {
    const sessions = await this.sessionRepo.find({
      where: {
        userId,
        revokedAt: IsNull(),
        expiresAt: MoreThan(new Date()),
      },
      order: { lastUsedAt: 'DESC', createdAt: 'DESC' },
    });

    return sessions.map((s) => ({
      sessionId: s.sessionId,
      ipAddress: s.ipAddress,
      userAgent: s.userAgent,
      deviceInfo: s.deviceInfo,
      lastUsedAt: s.lastUsedAt,
      expiresAt: s.expiresAt,
      createdAt: s.createdAt,
    }));
  }

  async revokeUserSession(userId: number, sessionId: string): Promise<void> {
    const session = await this.sessionRepo.findOne({
      where: { userId, sessionId, revokedAt: IsNull() },
    });
    if (!session) {
      throw new NotFoundException('Active session not found');
    }
    session.revokedAt = new Date();
    await this.sessionRepo.save(session);
    await this.redisCache.del(this.sessionActiveCacheKey(sessionId));
  }
}
