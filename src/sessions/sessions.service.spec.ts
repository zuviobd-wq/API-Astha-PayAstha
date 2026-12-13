import { ConflictException } from '@nestjs/common';
import { SessionsService } from './sessions.service.js';

describe('SessionsService', () => {
  it('consumes the expected active refresh token exactly once', async () => {
    const update = vi.fn().mockResolvedValue({ affected: 1 });
    const create = vi.fn((session) => session);
    const save = vi.fn().mockImplementation(async (session) => session);
    const sessionRepo = {
      update,
      create,
      save,
    };
    const manager = { getRepository: vi.fn().mockReturnValue(sessionRepo) };
    const dataSource = {
      transaction: vi.fn((callback) => callback(manager)),
    };
    const service = new SessionsService(sessionRepo as never, dataSource as never);

    await service.rotateSession('old-session', 'expected-hash', {
      userId: 12,
      sessionId: 'new-session',
      tokenHash: 'replacement-hash',
      ipAddress: null,
      userAgent: null,
      deviceInfo: null,
      expiresAt: new Date(Date.now() + 60_000),
    });

    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: 'old-session',
        tokenHash: 'expected-hash',
        revokedAt: expect.anything(),
        expiresAt: expect.anything(),
      }),
      expect.objectContaining({ replacedBySessionId: 'new-session' }),
    );
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('does not create a replacement if another request consumed the token', async () => {
    const update = vi.fn().mockResolvedValue({ affected: 0 });
    const save = vi.fn();
    const sessionRepo = { update, create: vi.fn(), save };
    const manager = { getRepository: vi.fn().mockReturnValue(sessionRepo) };
    const dataSource = {
      transaction: vi.fn(async (callback) => callback(manager)),
    };
    const service = new SessionsService(sessionRepo as never, dataSource as never);

    await expect(
      service.rotateSession('old-session', 'expected-hash', {
        userId: 12,
        sessionId: 'new-session',
        tokenHash: 'replacement-hash',
        ipAddress: null,
        userAgent: null,
        deviceInfo: null,
        expiresAt: new Date(Date.now() + 60_000),
      }),
    ).rejects.toThrow(ConflictException);

    expect(save).not.toHaveBeenCalled();
  });
});
