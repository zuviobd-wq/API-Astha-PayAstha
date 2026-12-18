import {
  BadRequestException,
  ConflictException,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { verifyPassword } from '../common/utils/password.util.js';
import { randomBytes, randomUUID } from 'node:crypto';
import type { CookieOptions, Response } from 'express';
import { IsNull, MoreThan, Repository } from 'typeorm';
import { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import { ReferralsService } from '../referrals/referrals.service.js';
import { RoleName } from '../common/enums/role-name.enum.js';
import { AgentCategory } from '../common/enums/agent-category.enum.js';
import { UserStatus } from '../common/enums/user-status.enum.js';
import type {
  AuthenticatedUser,
  JwtAccessPayload,
  JwtRefreshPayload,
} from '../common/interfaces/authenticated-user.interface.js';
import {
  extractDeviceInfo,
  hashToken,
  timingSafeEqualHex,
} from '../common/utils/request-metadata.util.js';
import { parseNidDocuments } from '../common/utils/nid-document.util.js';
import { getJwtSecret } from '../common/utils/jwt-secret.util.js';
import type { UploadedNidDocuments } from '../common/interceptors/nid-document-upload.interceptor.js';
import {
  PermissionsService,
  type RequestMeta,
} from '../permissions/permissions.service.js';
import { SessionsService } from '../sessions/sessions.service.js';
import { Role } from '../roles/entities/role.entity.js';
import { Permission } from '../permissions/entities/permission.entity.js';
import { UserPermission } from '../permissions/entities/user-permission.entity.js';
import { RefreshSession } from '../sessions/entities/refresh-session.entity.js';
import { User } from '../users/entities/user.entity.js';
import { InvestmentPlan } from '../investment-plans/entities/investment-plan.entity.js';
import { PlanStatus } from '../common/enums/investment.enum.js';
import { hashPassword } from '../users/users.service.js';
import type { RegisterDto } from './dto/auth.dto.js';
import { PasswordResetToken } from './entities/password-reset-token.entity.js';
import type { ValidatedRefreshRequest } from './strategies/jwt-refresh.strategy.js';

const MAX_FAILED_LOGIN_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000;
const PASSWORD_RESET_TTL_MS = 15 * 60 * 1000;

export function parseDurationToMs(
  value: string | undefined,
  fallbackMs: number,
): number {
  if (!value) return fallbackMs;
  const trimmed = value.trim();
  const match = /^(\d+)(s|m|h|d)?$/i.exec(trimmed);
  if (!match) return fallbackMs;
  const amount = Number(match[1]);
  const unit = (match[2] ?? 's').toLowerCase();
  const multipliers: Record<string, number> = {
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
    d: 24 * 60 * 60 * 1000,
  };
  return amount * (multipliers[unit] ?? 1000);
}

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    @InjectRepository(InvestmentPlan)
    private readonly planRepo: Repository<InvestmentPlan>,
    @InjectRepository(Role)
    private readonly roleRepo: Repository<Role>,
    @InjectRepository(Permission)
    private readonly permissionRepo: Repository<Permission>,
    @InjectRepository(UserPermission)
    private readonly userPermissionRepo: Repository<UserPermission>,
    @InjectRepository(PasswordResetToken)
    private readonly resetTokenRepo: Repository<PasswordResetToken>,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly sessionsService: SessionsService,
    private readonly permissionsService: PermissionsService,
    private readonly auditLogsService: AuditLogsService,
    @Optional() private readonly referralsService?: ReferralsService,
  ) {}

  private get accessSecret(): string {
    return getJwtSecret(this.configService, 'JWT_ACCESS_SECRET');
  }

  private get refreshSecret(): string {
    return getJwtSecret(this.configService, 'JWT_REFRESH_SECRET');
  }

  private get accessTtlMs(): number {
    return parseDurationToMs(
      this.configService.get<string>('JWT_ACCESS_EXPIRES_IN'),
      15 * 60 * 1000,
    );
  }

  private get refreshTtlMs(): number {
    return parseDurationToMs(
      this.configService.get<string>('JWT_REFRESH_EXPIRES_IN'),
      7 * 24 * 60 * 60 * 1000,
    );
  }

  private getBaseCookieOptions(): CookieOptions {
    const isProd = this.configService.get<string>('NODE_ENV') === 'production';
    const secureEnv = this.configService.get<string>('COOKIE_SECURE');
    const secure = isProd || secureEnv === 'true';
    const sameSiteRaw = this.configService
      .get<string>('COOKIE_SAMESITE', 'lax')
      .toLowerCase();
    const sameSite: CookieOptions['sameSite'] = isProd
      ? 'none'
      : sameSiteRaw === 'strict' ||
          sameSiteRaw === 'none' ||
          sameSiteRaw === 'lax'
        ? sameSiteRaw
        : 'lax';
    const domain = this.configService.get<string>('COOKIE_DOMAIN') || undefined;

    return {
      secure,
      sameSite,
      domain,
    };
  }

  setAuthCookies(
    res: Response,
    accessToken: string,
    refreshToken: string,
  ): string {
    const base = this.getBaseCookieOptions();
    const csrfToken = randomBytes(32).toString('hex');

    res.cookie('access_token', accessToken, {
      ...base,
      httpOnly: true,
      path: '/',
      maxAge: this.accessTtlMs,
    });

    // Clear the former API-only path cookie during migration to a root-scoped
    // refresh cookie, which Proxy needs to renew sessions on page navigation.
    res.clearCookie('refresh_token', {
      ...base,
      httpOnly: true,
      path: '/api/v1/auth',
    });
    res.cookie('refresh_token', refreshToken, {
      ...base,
      httpOnly: true,
      path: '/',
      maxAge: this.refreshTtlMs,
    });

    res.cookie('csrf_token', csrfToken, {
      ...base,
      httpOnly: false,
      path: '/',
      maxAge: this.refreshTtlMs,
    });

    return csrfToken;
  }

  clearAuthCookies(res: Response): void {
    const base = this.getBaseCookieOptions();
    res.clearCookie('access_token', { ...base, httpOnly: true, path: '/' });
    res.clearCookie('refresh_token', {
      ...base,
      httpOnly: true,
      path: '/',
    });
    res.clearCookie('refresh_token', {
      ...base,
      httpOnly: true,
      path: '/api/v1/auth',
    });
    res.clearCookie('csrf_token', { ...base, httpOnly: false, path: '/' });
  }

  issueCsrfCookie(res: Response): string {
    const base = this.getBaseCookieOptions();
    const csrfToken = randomBytes(32).toString('hex');
    res.cookie('csrf_token', csrfToken, {
      ...base,
      httpOnly: false,
      path: '/',
      maxAge: this.refreshTtlMs,
    });
    return csrfToken;
  }

  async validateUserCredentials(
    email: string,
    password: string,
    meta: RequestMeta,
  ): Promise<User> {
    const normalizedEmail = email.trim().toLowerCase();
    const user = await this.userRepo
      .createQueryBuilder('user')
      .addSelect('user.password')
      .addSelect('user.failedLoginAttempts')
      .addSelect('user.lockedUntil')
      .leftJoinAndSelect('user.role', 'role')
      .where('user.email = :email', { email: normalizedEmail })
      .andWhere('user.deletedAt IS NULL')
      .getOne();

    if (!user) {
      await this.auditLogsService.record({
        action: 'LOGIN_FAILED',
        module: 'auth',
        description: `Failed login attempt for unknown email ${normalizedEmail}`,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      throw new UnauthorizedException('Invalid email or password');
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      await this.auditLogsService.record({
        actorUserId: user.id,
        targetUserId: user.id,
        action: 'LOGIN_BLOCKED_LOCKOUT',
        module: 'auth',
        description: `Blocked login attempt during lockout for ${user.email}`,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      throw new UnauthorizedException('Invalid email or password');
    }

    if (user.status !== UserStatus.ACTIVE) {
      await this.auditLogsService.record({
        actorUserId: user.id,
        targetUserId: user.id,
        action: 'LOGIN_BLOCKED_STATUS',
        module: 'auth',
        description: `Blocked login attempt for ${user.status} account ${user.email}`,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      throw new UnauthorizedException('Invalid email or password');
    }

    const isPasswordValid = await verifyPassword(user.password, password);
    if (!isPasswordValid) {
      const nextAttempts = (user.failedLoginAttempts ?? 0) + 1;
      const shouldLock = nextAttempts >= MAX_FAILED_LOGIN_ATTEMPTS;

      await this.userRepo.update(user.id, {
        failedLoginAttempts: shouldLock ? 0 : nextAttempts,
        lockedUntil: shouldLock
          ? new Date(Date.now() + LOCKOUT_DURATION_MS)
          : null,
      });

      await this.auditLogsService.record({
        actorUserId: user.id,
        targetUserId: user.id,
        action: 'LOGIN_FAILED',
        module: 'auth',
        description: `Invalid password attempt (${nextAttempts}) for ${user.email}`,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      throw new UnauthorizedException('Invalid email or password');
    }

    return user;
  }

  private async signTokens(userId: number, sessionId: string) {
    const accessPayload: JwtAccessPayload = {
      sub: userId,
      sid: sessionId,
      type: 'access',
    };
    const refreshPayload: JwtRefreshPayload = {
      sub: userId,
      sid: sessionId,
      jti: randomUUID(),
      type: 'refresh',
    };

    const [accessToken, refreshToken] = await Promise.all([
      this.jwtService.signAsync(accessPayload, {
        secret: this.accessSecret,
        algorithm: 'HS256',
        expiresIn: Math.floor(this.accessTtlMs / 1000),
      }),
      this.jwtService.signAsync(refreshPayload, {
        secret: this.refreshSecret,
        algorithm: 'HS256',
        expiresIn: Math.floor(this.refreshTtlMs / 1000),
      }),
    ]);

    return { accessToken, refreshToken };
  }

  async register(
    dto: RegisterDto,
    _res: Response,
    meta: RequestMeta,
    nidDocuments?: UploadedNidDocuments,
  ) {
    const normalizedEmail = dto.email.trim().toLowerCase();
    const existingEmail = await this.userRepo.findOne({
      where: { email: normalizedEmail },
      withDeleted: true,
    });
    if (existingEmail) {
      throw new ConflictException('Email is already registered');
    }

    if (dto.phone) {
      const existingPhone = await this.userRepo.findOne({
        where: { phone: dto.phone },
        withDeleted: true,
      });
      if (existingPhone) {
        throw new ConflictException('Phone number is already registered');
      }
    }

    if (dto.nidNumber) {
      const existingNid = await this.userRepo.findOne({
        where: { nidNumber: dto.nidNumber.trim() },
        withDeleted: true,
      });
      if (existingNid) {
        throw new ConflictException('NID number is already registered');
      }
    }

    const agentRole = await this.roleRepo.findOne({
      where: { name: RoleName.AGENT },
    });
    if (!agentRole) {
      throw new BadRequestException('Default AGENT role is not configured');
    }

    const selectedCategory = await this.planRepo.findOne({
      where: {
        id: dto.categoryId,
        status: PlanStatus.ACTIVE,
        deletedAt: IsNull(),
      },
    });
    if (!selectedCategory) {
      throw new BadRequestException('Selected category is unavailable');
    }
    if (
      ![AgentCategory.A, AgentCategory.B].includes(
        selectedCategory.categoryTier as unknown as AgentCategory,
      )
    ) {
      throw new BadRequestException(
        'Agent registration is available for Category A and Category B only',
      );
    }

    let referredByAgentId: number | null = null;
    if (dto.referralCode?.trim() && this.referralsService) {
      try {
        const validatedRef = await this.referralsService.validateReferralCode(
          dto.referralCode,
        );
        referredByAgentId = validatedRef.referrer.id;
      } catch {
        referredByAgentId = null;
      }
    }

    const passwordHash = await hashPassword(dto.password);
    const now = new Date();
    const generatedReferralCode = this.referralsService
      ? await this.referralsService.generateUniqueReferralCode()
      : null;

    const createdUser = await this.userRepo.manager.transaction(
      async (manager) => {
        const userRepo = manager.getRepository(User);
        const saved = await userRepo.save(
          userRepo.create({
            fullName: dto.fullName.trim(),
            email: normalizedEmail,
            phone: dto.phone?.trim() || null,
            telegram: dto.telegram.trim(),
            nidNumber: dto.nidNumber?.trim() || null,
            ...parseNidDocuments(nidDocuments),
            businessName: dto.businessName?.trim() || null,
            address: dto.address?.trim() || null,
            password: passwordHash,
            roleId: agentRole.id,
            agentCategory:
              selectedCategory.categoryTier as unknown as AgentCategory,
            agentCategoryId: selectedCategory.id,
            status: UserStatus.ACTIVE,
            referralCode: generatedReferralCode,
            referredByAgentId,
            referralCreatedAt: referredByAgentId ? now : null,
            createdIp: meta.ipAddress,
            createdUserAgent: meta.userAgent,
            updatedIp: meta.ipAddress,
            updatedUserAgent: meta.userAgent,
          }),
        );

        if (referredByAgentId && this.referralsService) {
          await this.referralsService.createPendingRewardsForRegisteredAgent(
            manager,
            saved.id,
            referredByAgentId,
            now,
          );
        }

        return saved;
      },
    );

    await this.auditLogsService.record({
      actorUserId: createdUser.id,
      targetUserId: createdUser.id,
      action: 'AGENT_REGISTERED_SECURITY_DEPOSIT_REQUIRED',
      module: 'auth',
      description: `Agent ${createdUser.email} registered; security deposit approval is required before financial services`,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return {
      requiresApproval: false,
      requiresSecurityDeposit: true,
      category: {
        id: selectedCategory.id,
        name: selectedCategory.name,
        categoryTier: selectedCategory.categoryTier,
      },
      user: {
        id: createdUser.id,
        fullName: createdUser.fullName,
        email: createdUser.email,
        role: { id: agentRole.id, name: agentRole.name },
        status: createdUser.status,
      },
    };
  }

  async login(user: User, res: Response, meta: RequestMeta) {
    const sessionId = randomUUID();
    const { accessToken, refreshToken } = await this.signTokens(
      user.id,
      sessionId,
    );

    const tokenHash = hashToken(refreshToken, this.refreshSecret);
    const expiresAt = new Date(Date.now() + this.refreshTtlMs);

    await Promise.all([
      this.sessionsService.createSession({
        userId: user.id,
        sessionId,
        tokenHash,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        deviceInfo: extractDeviceInfo(meta.userAgent),
        expiresAt,
      }),
      this.userRepo.update(user.id, {
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: new Date(),
        lastLoginIp: meta.ipAddress,
        lastLoginUserAgent: meta.userAgent,
      }),
    ]);

    const csrfToken = this.setAuthCookies(res, accessToken, refreshToken);
    const [permissions] = await Promise.all([
      this.permissionsService.getEffectivePermissionKeys(
        user.id,
        user.roleId,
        user.role.name,
      ),
      this.auditLogsService.record({
        actorUserId: user.id,
        targetUserId: user.id,
        action: 'LOGIN_SUCCESS',
        module: 'auth',
        description: `User ${user.email} logged in`,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      }),
    ]);

    return {
      csrfToken,
      user: {
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        role: {
          id: user.role.id,
          name: user.role.name,
        },
        status: user.status,
        permissions,
      },
    };
  }

  async refreshTokens(
    validated: ValidatedRefreshRequest,
    res: Response,
    meta: RequestMeta,
  ) {
    const { payload, rawRefreshToken } = validated;
    const session = await this.sessionsService.findBySessionId(payload.sid);

    if (!session) {
      this.clearAuthCookies(res);
      throw new UnauthorizedException('Refresh session not found');
    }

    // Detect refresh token reuse: if the session was already revoked, revoke all user sessions
    if (session.revokedAt !== null) {
      await this.sessionsService.revokeAllUserSessions(session.userId);
      this.clearAuthCookies(res);
      await this.auditLogsService.record({
        actorUserId: session.userId,
        targetUserId: session.userId,
        action: 'REFRESH_TOKEN_REUSE_DETECTED',
        module: 'auth',
        description: `Detected reuse of revoked refresh token for session ${session.sessionId}; revoked all user sessions`,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      throw new UnauthorizedException(
        'Refresh token reuse detected. All sessions have been revoked.',
      );
    }

    if (session.expiresAt <= new Date()) {
      this.clearAuthCookies(res);
      throw new UnauthorizedException('Refresh session expired');
    }

    const incomingHash = hashToken(rawRefreshToken, this.refreshSecret);
    if (!timingSafeEqualHex(incomingHash, session.tokenHash)) {
      await this.sessionsService.revokeAllUserSessions(session.userId);
      this.clearAuthCookies(res);
      throw new UnauthorizedException('Invalid refresh token');
    }

    const user = await this.userRepo.findOne({
      where: { id: session.userId, deletedAt: IsNull() },
      relations: ['role'],
    });
    if (!user || user.status !== UserStatus.ACTIVE) {
      await this.sessionsService.revokeAllUserSessions(session.userId);
      this.clearAuthCookies(res);
      throw new UnauthorizedException('Account is inactive or unavailable');
    }

    const newSessionId = randomUUID();
    const { accessToken, refreshToken } = await this.signTokens(
      user.id,
      newSessionId,
    );
    const newHash = hashToken(refreshToken, this.refreshSecret);

    try {
      await this.sessionsService.rotateSession(session.sessionId, incomingHash, {
        userId: user.id,
        sessionId: newSessionId,
        tokenHash: newHash,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        deviceInfo: extractDeviceInfo(meta.userAgent),
        expiresAt: new Date(Date.now() + this.refreshTtlMs),
      });
    } catch (error) {
      if (!(error instanceof ConflictException)) throw error;

      // A competing request consumed this token after our initial read. Treat it
      // as refresh-token reuse and revoke the winning replacement as well.
      await this.sessionsService.revokeAllUserSessions(user.id);
      this.clearAuthCookies(res);
      await this.auditLogsService.record({
        actorUserId: user.id,
        targetUserId: user.id,
        action: 'REFRESH_TOKEN_REUSE_DETECTED',
        module: 'auth',
        description: `Detected concurrent refresh token reuse for session ${session.sessionId}; revoked all user sessions`,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      throw new UnauthorizedException(
        'Refresh token reuse detected. All sessions have been revoked.',
      );
    }

    const csrfToken = this.setAuthCookies(res, accessToken, refreshToken);

    return {
      csrfToken,
    };
  }

  async logout(
    actor: AuthenticatedUser,
    res: Response,
    meta: RequestMeta,
  ): Promise<void> {
    await this.sessionsService.revokeSession(actor.sessionId);
    this.clearAuthCookies(res);

    await this.auditLogsService.record({
      actorUserId: actor.id,
      targetUserId: actor.id,
      action: 'LOGOUT',
      module: 'auth',
      description: `User ${actor.email} logged out`,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
  }

  async logoutAll(
    actor: AuthenticatedUser,
    res: Response,
    meta: RequestMeta,
  ): Promise<void> {
    await this.sessionsService.revokeAllUserSessions(actor.id);
    this.clearAuthCookies(res);

    await this.auditLogsService.record({
      actorUserId: actor.id,
      targetUserId: actor.id,
      action: 'LOGOUT_ALL',
      module: 'auth',
      description: `User ${actor.email} logged out from all devices`,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
  }

  async changePassword(
    actor: AuthenticatedUser,
    currentPassword: string,
    newPassword: string,
    res: Response,
    meta: RequestMeta,
  ): Promise<void> {
    const user = await this.userRepo
      .createQueryBuilder('user')
      .addSelect('user.password')
      .where('user.id = :id', { id: actor.id })
      .getOne();

    if (!user) {
      throw new UnauthorizedException('User not found');
    }

    const isValid = await verifyPassword(user.password, currentPassword);
    if (!isValid) {
      throw new BadRequestException('Current password is incorrect');
    }

    if (currentPassword === newPassword) {
      throw new BadRequestException(
        'New password must be different from current password',
      );
    }

    const newHash = await hashPassword(newPassword);
    await this.userRepo.update(user.id, {
      password: newHash,
      updatedById: actor.id,
      updatedIp: meta.ipAddress,
      updatedUserAgent: meta.userAgent,
    });

    await this.sessionsService.revokeAllUserSessions(user.id);
    this.clearAuthCookies(res);

    await this.auditLogsService.record({
      actorUserId: actor.id,
      targetUserId: actor.id,
      action: 'PASSWORD_CHANGED',
      module: 'auth',
      description: `User ${actor.email} changed their password and revoked all sessions`,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
  }

  async forgotPassword(email: string, meta: RequestMeta) {
    const normalizedEmail = email.trim().toLowerCase();
    const user = await this.userRepo.findOne({
      where: { email: normalizedEmail, deletedAt: IsNull() },
    });

    if (!user || user.status !== UserStatus.ACTIVE) {
      return {
        message:
          'If an active account exists with that email, a password reset link has been generated.',
      };
    }

    const rawToken = randomBytes(32).toString('hex');
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(Date.now() + PASSWORD_RESET_TTL_MS);

    await this.resetTokenRepo.save(
      this.resetTokenRepo.create({
        userId: user.id,
        tokenHash,
        expiresAt,
      }),
    );

    await this.auditLogsService.record({
      actorUserId: user.id,
      targetUserId: user.id,
      action: 'PASSWORD_RESET_REQUESTED',
      module: 'auth',
      description: `Password reset requested for ${user.email}`,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return {
      message:
        'If an active account exists with that email, a password reset link has been generated.',
    };
  }

  async resetPassword(
    token: string,
    newPassword: string,
    meta: RequestMeta,
  ): Promise<void> {
    const tokenHash = hashToken(token);
    const record = await this.resetTokenRepo.findOne({
      where: {
        tokenHash,
        usedAt: IsNull(),
        expiresAt: MoreThan(new Date()),
      },
    });

    if (!record) {
      throw new BadRequestException('Invalid or expired password reset token');
    }

    const passwordHash = await hashPassword(newPassword);
    const now = new Date();
    const user = await this.userRepo.manager.transaction(async (manager) => {
      const resetTokens = manager.getRepository(PasswordResetToken);
      const claim = await resetTokens.update(
        {
          id: record.id,
          usedAt: IsNull(),
          expiresAt: MoreThan(now),
        },
        { usedAt: now },
      );
      if (claim.affected !== 1) {
        throw new BadRequestException(
          'Invalid or expired password reset token',
        );
      }

      const users = manager.getRepository(User);
      const targetUser = await users.findOne({
        where: { id: record.userId, deletedAt: IsNull() },
      });
      if (!targetUser || targetUser.status !== UserStatus.ACTIVE) {
        throw new BadRequestException('Account is inactive or unavailable');
      }

      await users.update(targetUser.id, {
        password: passwordHash,
        failedLoginAttempts: 0,
        lockedUntil: null,
        updatedById: targetUser.id,
        updatedIp: meta.ipAddress,
        updatedUserAgent: meta.userAgent,
      });
      await resetTokens.update(
        { userId: targetUser.id, usedAt: IsNull() },
        { usedAt: now },
      );
      await manager.getRepository(RefreshSession).update(
        { userId: targetUser.id, revokedAt: IsNull() },
        { revokedAt: now },
      );

      return targetUser;
    });

    await this.auditLogsService.record({
      actorUserId: user.id,
      targetUserId: user.id,
      action: 'PASSWORD_RESET_COMPLETED',
      module: 'auth',
      description: `Password reset completed for ${user.email}`,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
  }
}
