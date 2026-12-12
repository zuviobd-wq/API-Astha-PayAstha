import { ForbiddenException } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import { RoleName } from '../common/enums/role-name.enum.js';
import { UserStatus } from '../common/enums/user-status.enum.js';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface.js';
import { PermissionsService } from './permissions.service.js';

describe('PermissionsService', () => {
  const mockPermissionRepo = {
    find: vi.fn(),
  };
  const mockRolePermissionRepo = {
    find: vi.fn(),
  };
  const mockUserPermissionRepo = {
    find: vi.fn(),
  };
  const mockRoleRepo = {
    findOne: vi.fn(),
  };
  const mockUserRepo = {
    findOne: vi.fn(),
  };
  const mockDataSource = {
    transaction: vi.fn(),
  } as unknown as DataSource;
  const mockAuditLogsService = {
    record: vi.fn(),
  };
  const mockRedisCache = {
    get: vi.fn().mockResolvedValue(null),
    set: vi.fn().mockResolvedValue(undefined),
    del: vi.fn().mockResolvedValue(undefined),
    delByPattern: vi.fn().mockResolvedValue(undefined),
  };

  let service: PermissionsService;

  beforeEach(() => {
    vi.clearAllMocks();
    mockRedisCache.get.mockResolvedValue(null);
    service = new PermissionsService(
      mockPermissionRepo as any,
      mockRolePermissionRepo as any,
      mockUserPermissionRepo as any,
      mockRoleRepo as any,
      mockUserRepo as any,
      mockDataSource,
      mockAuditLogsService as any,
      mockRedisCache as any,
    );
  });

  it('returns all permission keys for ADMIN', async () => {
    mockPermissionRepo.find.mockResolvedValue([
      { permissionKey: 'donations.view' },
      { permissionKey: 'dashboard.view' },
    ]);

    const result = await service.getEffectivePermissionKeys(
      1,
      1,
      RoleName.ADMIN,
    );

    expect(result).toEqual(['dashboard.view', 'donations.view']);
    expect(mockRedisCache.set).toHaveBeenCalledWith('perm:v2:user:1', [
      'dashboard.view',
      'donations.view',
    ]);
  });

  it('returns cached effective permissions from Redis without querying DB', async () => {
    mockRedisCache.get.mockResolvedValue(['dashboard.view', 'reports.view']);

    const result = await service.getEffectivePermissionKeys(
      2,
      3,
      RoleName.EMPLOYEE,
    );

    expect(result).toEqual(['dashboard.view', 'reports.view']);
    expect(mockRolePermissionRepo.find).not.toHaveBeenCalled();
  });

  it('applies user_permissions overrides over role_permissions', async () => {
    mockRolePermissionRepo.find.mockResolvedValue([
      { permission: { permissionKey: 'dashboard.view' } },
      { permission: { permissionKey: 'donations.view' } },
    ]);
    mockUserPermissionRepo.find.mockResolvedValue([
      { granted: false, permission: { permissionKey: 'donations.view' } },
      { granted: true, permission: { permissionKey: 'reports.view' } },
    ]);

    const result = await service.getEffectivePermissionKeys(
      2,
      3,
      RoleName.EMPLOYEE,
    );

    expect(result).toEqual(['dashboard.view', 'reports.view']);
  });

  it('prevents AGENT from assigning permissions they do not possess', () => {
    const agent: AuthenticatedUser = {
      id: 3,
      email: 'agent@sky.com',
      fullName: 'Agent One',
      roleId: 2,
      roleName: RoleName.AGENT,
      status: UserStatus.ACTIVE,
      sessionId: 's1',
      permissions: ['employees.permissions.assign', 'donations.view'],
    };

    expect(() =>
      service.validateDelegationAuthority(agent, RoleName.EMPLOYEE, [
        'donations.view',
        'donations.delete',
      ]),
    ).toThrow(ForbiddenException);
  });

  it('prevents AGENT from assigning permissions to ADMIN or AGENT targets', () => {
    const agent: AuthenticatedUser = {
      id: 3,
      email: 'agent@sky.com',
      fullName: 'Agent One',
      roleId: 2,
      roleName: RoleName.AGENT,
      status: UserStatus.ACTIVE,
      sessionId: 's1',
      permissions: ['employees.permissions.assign', 'donations.view'],
    };

    expect(() =>
      service.validateDelegationAuthority(agent, RoleName.AGENT, [
        'donations.view',
      ]),
    ).toThrow(ForbiddenException);
  });

  it('prevents non-ADMIN EMPLOYEE from modifying their own permissions', async () => {
    const employee: AuthenticatedUser = {
      id: 10,
      email: 'emp@sky.com',
      fullName: 'Employee',
      roleId: 3,
      roleName: RoleName.EMPLOYEE,
      status: UserStatus.ACTIVE,
      sessionId: 's1',
      permissions: ['employees.permissions.assign', 'dashboard.view'],
    };
    mockUserRepo.findOne.mockResolvedValue({
      id: 10,
      roleId: 3,
      email: 'emp@sky.com',
      role: { id: 3, name: RoleName.EMPLOYEE },
    });

    await expect(
      service.assignUserPermissions(
        employee,
        10,
        [{ permissionKey: 'dashboard.view', granted: true }],
        { ipAddress: '127.0.0.1', userAgent: 'Vitest' },
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('prevents non-ADMIN EMPLOYEE from wiping permissions they do not possess on a peer EMPLOYEE', async () => {
    const actor: AuthenticatedUser = {
      id: 10,
      email: 'emp1@sky.com',
      fullName: 'Emp 1',
      roleId: 3,
      roleName: RoleName.EMPLOYEE,
      status: UserStatus.ACTIVE,
      sessionId: 's1',
      permissions: ['employees.permissions.assign', 'dashboard.view'],
    };
    mockUserRepo.findOne.mockResolvedValue({
      id: 11,
      roleId: 3,
      email: 'emp2@sky.com',
      role: { id: 3, name: RoleName.EMPLOYEE },
    });
    mockRolePermissionRepo.find.mockResolvedValue([]);
    mockUserPermissionRepo.find.mockResolvedValue([
      { granted: true, permission: { permissionKey: 'audit_logs.view' } },
    ]);

    await expect(
      service.assignUserPermissions(
        actor,
        11,
        [],
        { ipAddress: '127.0.0.1', userAgent: 'Vitest' },
      ),
    ).rejects.toThrow(ForbiddenException);
  });
});
