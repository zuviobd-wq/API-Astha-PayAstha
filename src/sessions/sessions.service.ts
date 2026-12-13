import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, MoreThan, Repository } from 'typeorm';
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
  ) {}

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
    return this.sessionRepo.save(session);
  }

  async findBySessionId(sessionId: string): Promise<RefreshSession | null> {
    return this.sessionRepo.findOne({ where: { sessionId } });
  }

  async isSessionActive(sessionId: string): Promise<boolean> {
    const count = await this.sessionRepo.count({
      where: {
        sessionId,
        revokedAt: IsNull(),
        expiresAt: MoreThan(new Date()),
      },
    });
    return count > 0;
  }

  async rotateSession(
    oldSessionId: string,
    expectedTokenHash: string,
    nextSession: CreateSessionInput,
  ): Promise<RefreshSession> {
    const saved = await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(RefreshSession);
      const now = new Date();
      const consumed = await repo.update(
        {
          sessionId: oldSessionId,
          tokenHash: expectedTokenHash,
          revokedAt: IsNull(),
          expiresAt: MoreThan(now),
        },
        {
          revokedAt: now,
          lastUsedAt: now,
          replacedBySessionId: nextSession.sessionId,
        },
      );
      if (consumed.affected !== 1) {
        throw new ConflictException('Refresh session was already consumed');
      }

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

    return saved;
  }

  async revokeSession(sessionId: string): Promise<void> {
    await this.sessionRepo.update(
      { sessionId, revokedAt: IsNull() },
      { revokedAt: new Date() },
    );
  }

  async revokeAllUserSessions(userId: number): Promise<void> {
    await this.sessionRepo.update(
      { userId, revokedAt: IsNull() },
      { revokedAt: new Date() },
    );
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
  }
}
