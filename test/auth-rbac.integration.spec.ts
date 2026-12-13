import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AuditLogsController } from '../src/audit-logs/audit-logs.controller.js';
import { AuditLogsService } from '../src/audit-logs/audit-logs.service.js';
import { AuthController } from '../src/auth/auth.controller.js';
import { AuthService } from '../src/auth/auth.service.js';
import { PasswordResetToken } from '../src/auth/entities/password-reset-token.entity.js';
import { JwtAccessStrategy } from '../src/auth/strategies/jwt-access.strategy.js';
import { JwtRefreshStrategy } from '../src/auth/strategies/jwt-refresh.strategy.js';
import { RoleName } from '../src/common/enums/role-name.enum.js';
import { UserStatus } from '../src/common/enums/user-status.enum.js';
import { JwtAuthGuard } from '../src/common/guards/jwt-auth.guard.js';
import { DashboardController } from '../src/dashboard/dashboard.controller.js';
import { DashboardService } from '../src/dashboard/dashboard.service.js';
import { Permission } from '../src/permissions/entities/permission.entity.js';
import { UserPermission } from '../src/permissions/entities/user-permission.entity.js';
import { PermissionsService } from '../src/permissions/permissions.service.js';
import { Role } from '../src/roles/entities/role.entity.js';
import { SessionsService } from '../src/sessions/sessions.service.js';
import { User } from '../src/users/entities/user.entity.js';
import { InvestmentPlan } from '../src/investment-plans/entities/investment-plan.entity.js';

const TEST_ACCESS_SECRET = 'test-access-secret-0123456789abcdef';
const TEST_REFRESH_SECRET = 'test-refresh-secret-0123456789abcdef';

describe('Auth & RBAC HTTP Integration', () => {
  let app: INestApplication;
  let jwtService: JwtService;

  let currentEmployeePermissions = ['dashboard.view', 'donations.view'];
  let currentUserStatus = UserStatus.ACTIVE;

  const usersById: Record<number, any> = {
    1: {
      id: 1,
      email: 'admin@sky.com',
      fullName: 'Super Admin',
      roleId: 1,
      role: { id: 1, name: RoleName.ADMIN },
      get status() {
        return UserStatus.ACTIVE;
      },
    },
    2: {
      id: 2,
      email: 'emp@sky.com',
      fullName: 'Employee One',
      roleId: 3,
      role: { id: 3, name: RoleName.EMPLOYEE },
      get status() {
        return currentUserStatus;
      },
    },
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [
            () => ({
              JWT_ACCESS_SECRET: TEST_ACCESS_SECRET,
              JWT_REFRESH_SECRET: TEST_REFRESH_SECRET,
              JWT_ACCESS_EXPIRES_IN: '15m',
              JWT_REFRESH_EXPIRES_IN: '7d',
            }),
          ],
        }),
        PassportModule.register({ defaultStrategy: 'jwt' }),
        JwtModule.register({}),
      ],
      controllers: [AuthController, DashboardController, AuditLogsController],
      providers: [
        AuthService,
        JwtAccessStrategy,
        JwtRefreshStrategy,
        {
          provide: APP_GUARD,
          useFactory: (reflector: Reflector) => new JwtAuthGuard(reflector),
          inject: [Reflector],
        },
        {
          provide: getRepositoryToken(User),
          useValue: {
            findOne: vi.fn(({ where }) =>
              Promise.resolve(usersById[where.id] ?? null),
            ),
            update: vi.fn(),
          },
        },
        { provide: getRepositoryToken(InvestmentPlan), useValue: { findOne: vi.fn() } },
        {
          provide: getRepositoryToken(Role),
          useValue: { findOne: vi.fn() },
        },
        {
          provide: getRepositoryToken(Permission),
          useValue: { findOne: vi.fn() },
        },
        {
          provide: getRepositoryToken(UserPermission),
          useValue: { save: vi.fn(), create: vi.fn() },
        },
        {
          provide: getRepositoryToken(PasswordResetToken),
          useValue: { findOne: vi.fn(), save: vi.fn(), create: vi.fn() },
        },
        {
          provide: PermissionsService,
          useValue: {
            getEffectivePermissionKeys: vi.fn(
              (_uid: string, _rid: string, roleName: string) => {
                if (roleName === RoleName.ADMIN) {
                  return Promise.resolve([
                    'dashboard.view',
                    'donations.view',
                    'donations.create',
                  ]);
                }
                return Promise.resolve(currentEmployeePermissions);
              },
            ),
          },
        },
        {
          provide: SessionsService,
          useValue: {
            isSessionActive: vi.fn().mockResolvedValue(true),
            createSession: vi.fn(),
            findBySessionId: vi.fn(),
            rotateSession: vi.fn(),
            revokeSession: vi.fn(),
            revokeAllUserSessions: vi.fn(),
          },
        },
        {
          provide: AuditLogsService,
          useValue: {
            record: vi.fn(),
            findAll: vi.fn().mockResolvedValue({ items: [], meta: { total: 0, page: 1, limit: 20, totalPages: 0 } }),
          },
        },
        {
          provide: DashboardService,
          useValue: {
            getAdminOverview: vi.fn().mockResolvedValue({ generatedAt: '2026-12-12T00:00:00Z' }),
          },
        },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }),
    );
    await app.init();
    jwtService = moduleRef.get(JwtService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    currentEmployeePermissions = ['dashboard.view', 'donations.view'];
    currentUserStatus = UserStatus.ACTIVE;
  });

  it('returns 401 when access token is missing', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/dashboard/overview')
      .expect(401);
  });

  it('returns 401 when access token is expired', async () => {
    const expiredToken = await jwtService.signAsync(
      { sub: 2, sid: 'sid-1', type: 'access' },
      { secret: TEST_ACCESS_SECRET, expiresIn: -10 },
    );

    await request(app.getHttpServer())
      .get('/api/v1/dashboard/overview')
      .set('Authorization', `Bearer ${expiredToken}`)
      .expect(401);
  });

  it('allows EMPLOYEE to access assigned page but returns 403 for unassigned resource', async () => {
    const empToken = await jwtService.signAsync(
      { sub: 2, sid: 'sid-1', type: 'access' },
      { secret: TEST_ACCESS_SECRET, expiresIn: 900 },
    );

    await request(app.getHttpServer())
      .get('/api/v1/dashboard/overview')
      .set('Authorization', `Bearer ${empToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .get('/api/v1/dashboard/admin-overview')
      .set('Authorization', `Bearer ${empToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .get('/api/v1/audit-logs')
      .set('Authorization', `Bearer ${empToken}`)
      .expect(403);

    currentEmployeePermissions = ['dashboard.view', 'audit_logs.view'];
    await request(app.getHttpServer())
      .get('/api/v1/audit-logs')
      .set('Authorization', `Bearer ${empToken}`)
      .expect(200);
  });

  it('immediately blocks access when permission is revoked without re-issuing JWT', async () => {
    const empToken = await jwtService.signAsync(
      { sub: 2, sid: 'sid-1', type: 'access' },
      { secret: TEST_ACCESS_SECRET, expiresIn: 900 },
    );

    await request(app.getHttpServer())
      .get('/api/v1/dashboard/overview')
      .set('Authorization', `Bearer ${empToken}`)
      .expect(200);

    // Revoke dashboard.view in DB
    currentEmployeePermissions = [];

    await request(app.getHttpServer())
      .get('/api/v1/dashboard/overview')
      .set('Authorization', `Bearer ${empToken}`)
      .expect(403);
  });

  it('allows ADMIN unrestricted access to all protected resources', async () => {
    const adminToken = await jwtService.signAsync(
      { sub: 1, sid: 'sid-admin', type: 'access' },
      { secret: TEST_ACCESS_SECRET, expiresIn: 900 },
    );

    await request(app.getHttpServer())
      .get('/api/v1/audit-logs')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
  });

  it('rejects inactive users even with a valid JWT', async () => {
    const empToken = await jwtService.signAsync(
      { sub: 2, sid: 'sid-1', type: 'access' },
      { secret: TEST_ACCESS_SECRET, expiresIn: 900 },
    );
    currentUserStatus = UserStatus.INACTIVE;

    await request(app.getHttpServer())
      .get('/api/v1/dashboard/overview')
      .set('Authorization', `Bearer ${empToken}`)
      .expect(401);
  });

  it('authenticates via HTTP-only access_token cookie', async () => {
    const empToken = await jwtService.signAsync(
      { sub: 2, sid: 'sid-cookie', type: 'access' },
      { secret: TEST_ACCESS_SECRET, expiresIn: 900 },
    );

    await request(app.getHttpServer())
      .get('/api/v1/dashboard/overview')
      .set('Cookie', [`access_token=${empToken}`])
      .expect(200);
  });
});
