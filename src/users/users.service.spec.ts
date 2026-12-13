import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import { RoleName } from '../common/enums/role-name.enum.js';
import { AgentCategory } from '../common/enums/agent-category.enum.js';
import { UserStatus } from '../common/enums/user-status.enum.js';
import { NidDocumentSide } from '../common/interceptors/nid-document-upload.interceptor.js';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface.js';
import { UsersService } from './users.service.js';

describe('UsersService', () => {
  const mockCountQb = {
    innerJoin: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    andWhere: vi.fn().mockReturnThis(),
    getCount: vi.fn(),
  };

  const mockUserRepo = {
    findOne: vi.fn(),
    createQueryBuilder: vi.fn().mockReturnValue(mockCountQb),
    save: vi.fn(),
    softDelete: vi.fn(),
  };
  const mockRoleRepo = { findOne: vi.fn() };
  const mockPermissionRepo = { find: vi.fn() };
  const mockDataSource = { transaction: vi.fn() } as unknown as DataSource;
  const mockPermissionsService = {
    getEffectivePermissionKeys: vi.fn().mockResolvedValue(['dashboard.view']),
    validateDelegationAuthority: vi.fn(),
    invalidateUserPermissions: vi.fn(),
  };
  const mockSessionsService = {
    revokeAllUserSessions: vi.fn(),
  };
  const mockAuditLogsService = {
    record: vi.fn(),
  };

  let service: UsersService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new UsersService(
      mockUserRepo as any,
      mockRoleRepo as any,
      mockPermissionRepo as any,
      mockDataSource,
      mockPermissionsService as any,
      mockSessionsService as any,
      mockAuditLogsService as any,
    );
  });

  it('prevents AGENT from creating ADMIN accounts', async () => {
    const agent: AuthenticatedUser = {
      id: 2,
      email: 'agent@sky.com',
      fullName: 'Agent',
      roleId: 2,
      roleName: RoleName.AGENT,
      status: UserStatus.ACTIVE,
      sessionId: 's1',
      permissions: ['employees.create'],
    };

    await expect(
      service.createUser(
        agent,
        {
          fullName: 'New Admin',
          email: 'newadmin@sky.com',
          password: 'Password@123',
          role: RoleName.ADMIN,
        },
        { ipAddress: '127.0.0.1', userAgent: 'Vitest' },
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('requires a category when an administrator creates an agent', async () => {
    const admin: AuthenticatedUser = {
      id: 1,
      email: 'admin@sky.com',
      fullName: 'Admin',
      roleId: 1,
      roleName: RoleName.ADMIN,
      status: UserStatus.ACTIVE,
      sessionId: 's1',
      permissions: [],
    };
    mockUserRepo.findOne.mockResolvedValue(null);
    mockRoleRepo.findOne.mockResolvedValue({ id: 2, name: RoleName.AGENT });

    await expect(service.createUser(admin, {
      fullName: 'Agent One',
      email: 'agent@sky.com',
      password: 'Password@123',
      role: RoleName.AGENT,
    }, { ipAddress: '127.0.0.1', userAgent: 'Vitest' })).rejects.toThrow('Agent category must be selected');
  });

  it('prevents deactivating the last active ADMIN account', async () => {
    const admin: AuthenticatedUser = {
      id: 1,
      email: 'admin1@sky.com',
      fullName: 'Admin 1',
      roleId: 1,
      roleName: RoleName.ADMIN,
      status: UserStatus.ACTIVE,
      sessionId: 's1',
      permissions: [],
    };

    mockUserRepo.findOne.mockResolvedValue({
      id: 4,
      email: 'admin2@sky.com',
      status: UserStatus.ACTIVE,
      role: { id: 1, name: RoleName.ADMIN },
    });
    mockCountQb.getCount.mockResolvedValue(1);

    await expect(
      service.updateUserStatus(admin, 4, UserStatus.INACTIVE, {
        ipAddress: '127.0.0.1',
        userAgent: 'Vitest',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('returns complete profile metadata without exposing password hashes', async () => {
    mockUserRepo.findOne.mockResolvedValue({
      id: 5,
      fullName: 'Employee One',
      email: 'emp@sky.com',
      phone: '01700000000',
      profileImage: null,
      roleId: 3,
      role: { id: 3, name: RoleName.EMPLOYEE },
      nidFrontImageMimeType: 'image/png',
      nidBackImageMimeType: null,
      nidFrontImage: Buffer.from('private image'),
      status: UserStatus.ACTIVE,
      isEmailVerified: true,
      createdAt: new Date('2026-01-01T00:00:00Z'),
      createdBy: { id: 1, fullName: 'Super Admin' },
      createdIp: '10.0.0.1',
      updatedAt: new Date('2026-01-02T00:00:00Z'),
      updatedBy: { id: 1, fullName: 'Super Admin' },
      updatedIp: '10.0.0.1',
      lastLoginAt: new Date('2026-01-03T00:00:00Z'),
      lastLoginIp: '10.0.0.2',
      lastLoginUserAgent: 'Chrome',
    });

    const profile = await service.getMe(5);
    expect(profile).not.toHaveProperty('password');
    expect(profile).not.toHaveProperty('nidFrontImage');
    expect(profile).toMatchObject({
      hasNidFrontImage: true,
      hasNidBackImage: false,
    });
    expect(profile.permissions).toEqual(['dashboard.view']);
    expect(profile.metadata.createdBy).toEqual({
      id: 1,
      name: 'Super Admin',
    });
    expect(profile.metadata.lastLoginIp).toBe('10.0.0.2');
  });

  it('does not allow non-admin users to view stored NID images', async () => {
    const agent: AuthenticatedUser = {
      id: 2,
      email: 'agent@sky.com',
      fullName: 'Agent',
      roleId: 2,
      roleName: RoleName.AGENT,
      status: UserStatus.ACTIVE,
      sessionId: 's1',
      permissions: ['employees.view'],
    };

    await expect(
      service.getNidDocument(agent, 5, NidDocumentSide.FRONT),
    ).rejects.toThrow(ForbiddenException);
    expect(mockUserRepo.findOne).not.toHaveBeenCalled();
  });

  it('does not expose NID documents to employees with general user-view permission', async () => {
    const employee: AuthenticatedUser = {
      id: 7,
      email: 'employee@sky.com',
      fullName: 'Employee',
      roleId: 3,
      roleName: RoleName.EMPLOYEE,
      status: UserStatus.ACTIVE,
      sessionId: 's7',
      permissions: ['users.view'],
    };

    await expect(
      service.getNidDocument(employee, 5, NidDocumentSide.FRONT),
    ).rejects.toThrow(ForbiddenException);
    expect(mockUserRepo.findOne).not.toHaveBeenCalled();
  });

  it('requires commission-management permission before an employee changes agent rates', async () => {
    const employee: AuthenticatedUser = {
      id: 7,
      email: 'employee@sky.com',
      fullName: 'Employee',
      roleId: 3,
      roleName: RoleName.EMPLOYEE,
      status: UserStatus.ACTIVE,
      sessionId: 's7',
      permissions: ['users.update'],
    };
    mockUserRepo.findOne.mockResolvedValue({
      id: 5,
      email: 'agent@sky.com',
      fullName: 'Agent',
      roleId: 2,
      role: { id: 2, name: RoleName.AGENT },
    });

    await expect(
      service.updateUser(
        employee,
        5,
        { customDailyCommissionRate: 2 },
        { ipAddress: null, userAgent: null },
      ),
    ).rejects.toThrow(ForbiddenException);
    expect(mockUserRepo.save).not.toHaveBeenCalled();
  });

  it('requires a concrete category ID when changing an agent tier', async () => {
    const admin: AuthenticatedUser = {
      id: 1,
      email: 'admin@sky.com',
      fullName: 'Admin',
      roleId: 1,
      roleName: RoleName.ADMIN,
      status: UserStatus.ACTIVE,
      sessionId: 's1',
      permissions: [],
    };
    const agent = {
      id: 4,
      fullName: 'Agent One',
      email: 'agent@sky.com',
      phone: null,
      profileImage: null,
      nidNumber: null,
      businessName: null,
      address: null,
      agentCategory: AgentCategory.B,
      roleId: 2,
      role: { id: 2, name: RoleName.AGENT },
      status: UserStatus.ACTIVE,
      isEmailVerified: true,
      createdAt: new Date(),
      createdBy: null,
      createdIp: null,
      updatedAt: new Date(),
      updatedBy: null,
      updatedIp: null,
      lastLoginAt: null,
      lastLoginIp: null,
      lastLoginUserAgent: null,
    };
    mockUserRepo.findOne.mockResolvedValue(agent);
    mockUserRepo.save.mockResolvedValue(agent);

    await expect(service.updateUser(admin, agent.id, { agentCategory: AgentCategory.A }, {
      ipAddress: '127.0.0.1',
      userAgent: 'Vitest',
    })).rejects.toThrow(BadRequestException);
    expect(agent.agentCategory).toBe(AgentCategory.B);
  });
});
