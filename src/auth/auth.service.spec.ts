import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { hashPassword } from '../common/utils/password.util.js';
import type { Response } from 'express';
import { RoleName } from '../common/enums/role-name.enum.js';
import { UserStatus } from '../common/enums/user-status.enum.js';
import { hashToken } from '../common/utils/request-metadata.util.js';
import { User } from '../users/entities/user.entity.js';
import { AuthService } from './auth.service.js';
import { PasswordResetToken } from './entities/password-reset-token.entity.js';

const TEST_ACCESS_SECRET = 'access-test-secret-0123456789abcdef0123456789';
const TEST_REFRESH_SECRET = 'refresh-test-secret-0123456789abcdef0123456789';

describe('AuthService', () => {
  const mockQueryBuilder = {
    addSelect: vi.fn().mockReturnThis(),
    leftJoinAndSelect: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    andWhere: vi.fn().mockReturnThis(),
    getOne: vi.fn(),
  };

  const mockUserRepo = {
    createQueryBuilder: vi.fn().mockReturnValue(mockQueryBuilder),
    findOne: vi.fn(),
    update: vi.fn(),
    manager: undefined as any,
  };
  const mockRoleRepo = { findOne: vi.fn() };
  const mockPermissionRepo = { findOne: vi.fn() };
  const mockUserPermissionRepo = { save: vi.fn(), create: vi.fn() };
  const mockResetTokenRepo = {
    save: vi.fn(),
    findOne: vi.fn(),
    create: vi.fn(),
  };
  const mockJwtService = {
    signAsync: vi.fn().mockResolvedValue('signed-jwt-token'),
  } as unknown as JwtService;
  const mockConfigService = {
    get: vi.fn((key: string, def?: string) => {
      const map: Record<string, string> = {
        JWT_ACCESS_EXPIRES_IN: '15m',
        JWT_REFRESH_EXPIRES_IN: '7d',
        COOKIE_SECURE: 'false',
        COOKIE_SAMESITE: 'lax',
      };
      return map[key] ?? def;
    }),
    getOrThrow: vi.fn((key: string) =>
      key === 'JWT_ACCESS_SECRET' ? TEST_ACCESS_SECRET : TEST_REFRESH_SECRET,
    ),
  } as unknown as ConfigService;

  const mockSessionsService = {
    createSession: vi.fn(),
    findBySessionId: vi.fn(),
    rotateSession: vi.fn(),
    revokeSession: vi.fn(),
    revokeAllUserSessions: vi.fn(),
  };
  const mockPermissionsService = {
    getEffectivePermissionKeys: vi.fn().mockResolvedValue(['dashboard.view']),
  };
  const mockAuditLogsService = {
    record: vi.fn(),
  };

  let service: AuthService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new AuthService(
      mockUserRepo as any,
      { findOne: vi.fn() } as any,
      mockRoleRepo as any,
      mockPermissionRepo as any,
      mockUserPermissionRepo as any,
      mockResetTokenRepo as any,
      mockJwtService,
      mockConfigService,
      mockSessionsService as any,
      mockPermissionsService as any,
      mockAuditLogsService as any,
    );
  });

  it('rejects inactive users during credential validation', async () => {
    mockQueryBuilder.getOne.mockResolvedValue({
      id: 'u1',
      email: 'inactive@sky.com',
      status: UserStatus.INACTIVE,
      password: 'hash',
      role: { id: 3, name: RoleName.EMPLOYEE },
    });

    await expect(
      service.validateUserCredentials('inactive@sky.com', 'Password@123', {
        ipAddress: '127.0.0.1',
        userAgent: 'Vitest',
      }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('rejects locked accounts during lockout window', async () => {
    mockQueryBuilder.getOne.mockResolvedValue({
      id: 'u1',
      email: 'locked@sky.com',
      status: UserStatus.ACTIVE,
      lockedUntil: new Date(Date.now() + 60_000),
      password: 'hash',
      role: { id: 3, name: RoleName.EMPLOYEE },
    });

    await expect(
      service.validateUserCredentials('locked@sky.com', 'Password@123', {
        ipAddress: '127.0.0.1',
        userAgent: 'Vitest',
      }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('verifies valid credentials with argon2id', async () => {
    const hash = await hashPassword('StrongPass@123');
    mockQueryBuilder.getOne.mockResolvedValue({
      id: 1,
      email: 'active@sky.com',
      status: UserStatus.ACTIVE,
      lockedUntil: null,
      failedLoginAttempts: 0,
      password: hash,
      role: { id: 1, name: RoleName.ADMIN },
    });

    const user = await service.validateUserCredentials(
      'active@sky.com',
      'StrongPass@123',
      { ipAddress: '127.0.0.1', userAgent: 'Vitest' },
    );
    expect(user.id).toBe(1);
  });

  it('detects refresh token reuse and revokes all user sessions', async () => {
    const cookieMock = vi.fn();
    const res = {
      cookie: cookieMock,
      clearCookie: vi.fn(),
    } as unknown as Response;
    mockSessionsService.findBySessionId.mockResolvedValue({
      sessionId: 'old-sid',
      userId: 1,
      revokedAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
    });

    await expect(
      service.refreshTokens(
        {
          payload: { sub: 1, sid: 'old-sid', jti: 'j1', type: 'refresh' },
          rawRefreshToken: 'reused-token',
        },
        res,
        { ipAddress: '127.0.0.1', userAgent: 'Vitest' },
      ),
    ).rejects.toThrow(UnauthorizedException);

    expect(mockSessionsService.revokeAllUserSessions).toHaveBeenCalledWith(1);
    expect(mockAuditLogsService.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'REFRESH_TOKEN_REUSE_DETECTED' }),
    );
  });

  it('rotates refresh tokens on valid refresh request', async () => {
    const cookieMock = vi.fn();
    const res = {
      cookie: cookieMock,
      clearCookie: vi.fn(),
    } as unknown as Response;
    const rawToken = 'valid-refresh-token';
    const expectedHash = hashToken(rawToken, TEST_REFRESH_SECRET);

    mockSessionsService.findBySessionId.mockResolvedValue({
      sessionId: 'sid-1',
      userId: 1,
      tokenHash: expectedHash,
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    });
    mockUserRepo.findOne.mockResolvedValue({
      id: 1,
      email: 'u1@sky.com',
      status: UserStatus.ACTIVE,
      role: { id: 3, name: RoleName.EMPLOYEE },
    });

    const result = await service.refreshTokens(
      {
        payload: { sub: 1, sid: 'sid-1', jti: 'j1', type: 'refresh' },
        rawRefreshToken: rawToken,
      },
      res,
      { ipAddress: '127.0.0.1', userAgent: 'Vitest' },
    );

    expect(result.csrfToken).toBeDefined();
    expect(mockSessionsService.rotateSession).toHaveBeenCalledTimes(1);
    expect(cookieMock).toHaveBeenCalledWith(
      'refresh_token',
      'signed-jwt-token',
      expect.objectContaining({ httpOnly: true }),
    );
  });

  it('revokes every session when concurrent refresh rotation loses the consume race', async () => {
    const clearCookie = vi.fn();
    const res = {
      cookie: vi.fn(),
      clearCookie,
    } as unknown as Response;
    const rawToken = 'valid-refresh-token';
    mockSessionsService.findBySessionId.mockResolvedValue({
      sessionId: 'sid-race',
      userId: 1,
      tokenHash: hashToken(rawToken, TEST_REFRESH_SECRET),
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    });
    mockSessionsService.rotateSession.mockRejectedValue(
      new ConflictException('Refresh session was already consumed'),
    );
    mockUserRepo.findOne.mockResolvedValue({
      id: 1,
      email: 'u1@sky.com',
      status: UserStatus.ACTIVE,
      role: { id: 3, name: RoleName.EMPLOYEE },
    });

    await expect(
      service.refreshTokens(
        {
          payload: { sub: 1, sid: 'sid-race', jti: 'j1', type: 'refresh' },
          rawRefreshToken: rawToken,
        },
        res,
        { ipAddress: null, userAgent: null },
      ),
    ).rejects.toThrow(UnauthorizedException);

    expect(mockSessionsService.revokeAllUserSessions).toHaveBeenCalledWith(1);
    expect(clearCookie).toHaveBeenCalled();
  });

  it('does not change the password when a reset token was already claimed', async () => {
    mockResetTokenRepo.findOne.mockResolvedValue({ id: 41, userId: 1 });
    const tokenUpdate = vi.fn().mockResolvedValue({ affected: 0 });
    const userUpdate = vi.fn();
    const resetRepo = { update: tokenUpdate };
    const sessionRepo = { update: vi.fn() };
    const manager: any = {
      getRepository: vi.fn((entity: unknown) => {
        if (entity === PasswordResetToken) return resetRepo;
        if (entity === User) {
          return { findOne: vi.fn(), update: userUpdate };
        }
        return sessionRepo;
      }),
    };
    mockUserRepo.manager = {
      transaction: vi.fn((callback: (manager: any) => unknown) => callback(manager)),
    };

    await expect(
      service.resetPassword('one-time-token', 'A-new-strong-passphrase', {
        ipAddress: null,
        userAgent: null,
      }),
    ).rejects.toThrow('Invalid or expired password reset token');

    expect(userUpdate).not.toHaveBeenCalled();
  });
});
