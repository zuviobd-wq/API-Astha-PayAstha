import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleInit,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import { PermissionAction } from '../common/enums/permission-action.enum.js';
import { RoleName } from '../common/enums/role-name.enum.js';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface.js';
import { RedisCacheService } from '../redis/redis-cache.service.js';
import { Role } from '../roles/entities/role.entity.js';
import { User } from '../users/entities/user.entity.js';
import type { UserPermissionAssignmentItemDto } from './dto/assign-permissions.dto.js';
import { Permission } from './entities/permission.entity.js';
import { RolePermission } from './entities/role-permission.entity.js';
import { UserPermission } from './entities/user-permission.entity.js';
import { PAGE_ACCESS_DEFINITIONS } from './page-access-catalog.js';

export interface RequestMeta {
  ipAddress: string | null;
  userAgent: string | null;
}

@Injectable()
export class PermissionsService implements OnModuleInit {
  private readonly logger = new Logger(PermissionsService.name);

  constructor(
    @InjectRepository(Permission)
    private readonly permissionRepo: Repository<Permission>,
    @InjectRepository(RolePermission)
    private readonly rolePermissionRepo: Repository<RolePermission>,
    @InjectRepository(UserPermission)
    private readonly userPermissionRepo: Repository<UserPermission>,
    @InjectRepository(Role)
    private readonly roleRepo: Repository<Role>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly dataSource: DataSource,
    private readonly auditLogsService: AuditLogsService,
    private readonly redisCache: RedisCacheService,
  ) {}

  async onModuleInit(): Promise<void> {
    try {
      await this.ensureCatalogPermissionsExist();
    } catch (error) {
      this.logger.error(
        'Failed to ensure catalog permissions exist during startup',
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  async ensureCatalogPermissionsExist(requestedKeys?: string[]): Promise<void> {
    const catalogKeys = new Set<string>(
      PAGE_ACCESS_DEFINITIONS.flatMap((def) => def.permissionKeys),
    );
    const targetKeys = requestedKeys
      ? requestedKeys.filter((key) => catalogKeys.has(key))
      : Array.from(catalogKeys);
    if (targetKeys.length === 0) return;

    const existing = await this.permissionRepo.find({
      where: { permissionKey: In(targetKeys) },
      select: ['permissionKey'],
    });
    const existingSet = new Set(existing.map((p) => p.permissionKey));
    const missing = targetKeys.filter((key) => !existingSet.has(key));
    if (missing.length === 0) return;

    const rows = missing.map((permissionKey) => {
      const parts = permissionKey.split('.');
      const modulePart = parts[0] || 'system';
      const rawAction = (parts[parts.length - 1] || 'VIEW').toUpperCase();
      const actionMap: Record<string, PermissionAction> = {
        VIEW: PermissionAction.VIEW,
        CREATE: PermissionAction.CREATE,
        UPDATE: PermissionAction.UPDATE,
        DELETE: PermissionAction.DELETE,
        APPROVE: PermissionAction.APPROVE,
        EXPORT: PermissionAction.EXPORT,
        MANAGE: PermissionAction.MANAGE,
        VERIFY: PermissionAction.APPROVE,
        ASSIGN: PermissionAction.MANAGE,
      };
      const action = actionMap[rawAction] ?? PermissionAction.MANAGE;
      const def = PAGE_ACCESS_DEFINITIONS.find((d) =>
        d.permissionKeys.includes(permissionKey),
      );
      return {
        name: def ? `${def.label} — ${permissionKey}` : permissionKey,
        permissionKey,
        module: modulePart,
        pageName: def?.label ?? modulePart,
        action,
        description: def
          ? `${def.label} (${permissionKey})`
          : `Access permission ${permissionKey}`,
      };
    });

    await this.permissionRepo
      .createQueryBuilder()
      .insert()
      .into(Permission)
      .values(rows)
      .orIgnore()
      .execute();
  }

  private userPermissionsCacheKey(userId: number): string {
    return `perm:v2:user:${userId}`;
  }

  async invalidateUserPermissions(userId: number): Promise<void> {
    await this.redisCache.del(this.userPermissionsCacheKey(userId));
  }

  async listAll(): Promise<Permission[]> {
    return this.permissionRepo.find({
      order: { module: 'ASC', action: 'ASC', permissionKey: 'ASC' },
    });
  }

  async listPageAccessCatalog() {
    await this.ensureCatalogPermissionsExist();
    const allPermissions = await this.listAll();
    const byKey = new Map(
      allPermissions.map((perm) => [perm.permissionKey, perm]),
    );
    const assignedKeys = new Set<string>();

    const pages = PAGE_ACCESS_DEFINITIONS.map((def) => {
      const permissions = def.permissionKeys
        .map((key) => byKey.get(key))
        .filter((perm): perm is Permission => Boolean(perm));
      for (const perm of permissions) {
        assignedKeys.add(perm.permissionKey);
      }
      return {
        id: def.id,
        label: def.label,
        route: def.route,
        group: def.group,
        description: def.description,
        permissionKeys: permissions.map((p) => p.permissionKey),
        permissions,
      };
    }).filter((page) => page.permissions.length > 0);

    const remaining = allPermissions.filter(
      (perm) => !assignedKeys.has(perm.permissionKey),
    );
    if (remaining.length > 0) {
      pages.push({
        id: 'other_permissions',
        label: 'Additional System Permissions',
        route: '/dashboard',
        group: 'Governance & Staff',
        description: 'Additional backend permissions not tied to a single admin page.',
        permissionKeys: remaining.map((p) => p.permissionKey),
        permissions: remaining,
      });
    }

    return pages;
  }

  /**
   * Computes effective permission keys for a user.
   * Precedence:
   * 1. ADMIN role always has unrestricted access (all permissions).
   * 2. Role permissions from `role_permissions`.
   * 3. Explicit user-level overrides from `user_permissions` (`granted: true` adds, `granted: false` revokes).
   */
  async getEffectivePermissionKeys(
    userId: number,
    roleId: number,
    roleName: string,
  ): Promise<string[]> {
    const cacheKey = this.userPermissionsCacheKey(userId);
    const cached = await this.redisCache.get<string[]>(cacheKey);
    if (cached) {
      return cached;
    }

    if (roleName === RoleName.ADMIN) {
      const all = await this.permissionRepo.find({ select: ['permissionKey'] });
      const keys = all.map((p) => p.permissionKey).sort();
      await this.redisCache.set(cacheKey, keys);
      return keys;
    }

    const [rolePerms, userOverrides] = await Promise.all([
      this.rolePermissionRepo.find({
        where: { roleId },
        relations: ['permission'],
      }),
      this.userPermissionRepo.find({
        where: { userId },
        relations: ['permission'],
      }),
    ]);

    const effective = new Set<string>();
    for (const rp of rolePerms) {
      if (rp.permission) {
        effective.add(rp.permission.permissionKey);
      }
    }

    for (const up of userOverrides) {
      if (!up.permission) continue;
      if (up.granted) {
        effective.add(up.permission.permissionKey);
      } else {
        effective.delete(up.permission.permissionKey);
      }
    }

    const keys = Array.from(effective).sort();
    await this.redisCache.set(cacheKey, keys);
    return keys;
  }

  async getUserPermissionsDetails(targetUserId: number, actor?: AuthenticatedUser) {
    const targetUser = await this.userRepo.findOne({
      where: { id: targetUserId },
      relations: ['role'],
    });
    if (!targetUser) {
      throw new NotFoundException('User not found');
    }

    if (
      actor &&
      (actor.roleName === RoleName.AGENT || actor.roleName === RoleName.STAR) &&
      actor.id !== targetUser.id
    ) {
      throw new ForbiddenException('You are not authorized to view this user permissions');
    }

    if (
      actor &&
      actor.roleName !== RoleName.ADMIN &&
      targetUser.role.name !== RoleName.EMPLOYEE &&
      actor.id !== targetUser.id
    ) {
      throw new ForbiddenException('You are not authorized to view this user permissions');
    }

    const [effectiveKeys, overrides] = await Promise.all([
      this.getEffectivePermissionKeys(
        targetUser.id,
        targetUser.roleId,
        targetUser.role.name,
      ),
      this.userPermissionRepo.find({
        where: { userId: targetUser.id },
        relations: ['permission'],
      }),
    ]);

    return {
      userId: targetUser.id,
      role: targetUser.role.name,
      effectivePermissions: effectiveKeys,
      overrides: overrides.map((o) => ({
        permissionKey: o.permission.permissionKey,
        granted: o.granted,
      })),
    };
  }

  /**
   * Validates that an actor is allowed to delegate the requested permissions to a target user.
   */
  validateDelegationAuthority(
    actor: AuthenticatedUser,
    targetRoleName: string,
    requestedPermissionKeys: string[],
  ): void {
    if (actor.roleName === RoleName.ADMIN) {
      return;
    }

    if (targetRoleName !== RoleName.EMPLOYEE) {
      throw new ForbiddenException(
        'Only ADMIN can assign permissions to ADMIN, AGENT, or STAR accounts',
      );
    }

    const actorPermSet = new Set(actor.permissions);
    if (!actorPermSet.has('employees.permissions.assign')) {
      throw new ForbiddenException(
        'You do not have permission to assign employee permissions',
      );
    }

    const unauthorized = requestedPermissionKeys.filter(
      (key) => !actorPermSet.has(key),
    );
    if (unauthorized.length > 0) {
      throw new ForbiddenException(
        `Privilege escalation denied: cannot assign permissions you do not possess (${unauthorized.join(', ')})`,
      );
    }
  }

  async assignUserPermissions(
    actor: AuthenticatedUser,
    targetUserId: number,
    items: UserPermissionAssignmentItemDto[],
    meta: RequestMeta,
  ) {
    const targetUser = await this.userRepo.findOne({
      where: { id: targetUserId },
      relations: ['role'],
    });
    if (!targetUser) {
      throw new NotFoundException('Target user not found');
    }

    if (targetUser.role.name === RoleName.ADMIN && actor.roleName !== RoleName.ADMIN) {
      throw new ForbiddenException('Cannot modify ADMIN permissions');
    }

    if (actor.roleName !== RoleName.ADMIN && actor.id === targetUser.id) {
      throw new ForbiddenException('You cannot modify your own permissions');
    }

    const uniqueKeys = Array.from(new Set(items.map((i) => i.permissionKey)));
    await this.ensureCatalogPermissionsExist(uniqueKeys);

    const foundPermissions =
      uniqueKeys.length > 0
        ? await this.permissionRepo.find({
            where: { permissionKey: In(uniqueKeys) },
          })
        : [];

    if (foundPermissions.length !== uniqueKeys.length) {
      const foundSet = new Set(foundPermissions.map((p) => p.permissionKey));
      const missing = uniqueKeys.filter((k) => !foundSet.has(k));
      throw new BadRequestException(
        `Unknown permission keys: ${missing.join(', ')}`,
      );
    }

    const permMap = new Map(foundPermissions.map((p) => [p.permissionKey, p]));
    const previousEffective = await this.getEffectivePermissionKeys(
      targetUser.id,
      targetUser.roleId,
      targetUser.role.name,
    );

    const rolePerms = await this.rolePermissionRepo.find({
      where: { roleId: targetUser.roleId },
      relations: ['permission'],
    });
    const nextEffectiveSet = new Set<string>(
      rolePerms
        .map((rp) => rp.permission?.permissionKey)
        .filter((k): k is string => Boolean(k)),
    );
    for (const item of items) {
      if (item.granted) {
        nextEffectiveSet.add(item.permissionKey);
      } else {
        nextEffectiveSet.delete(item.permissionKey);
      }
    }

    const previousSet = new Set(previousEffective);
    const changedKeys = Array.from(
      new Set([
        ...Array.from(nextEffectiveSet).filter((k) => !previousSet.has(k)),
        ...previousEffective.filter((k) => !nextEffectiveSet.has(k)),
      ]),
    );

    // Prevent privilege escalation and horizontal permission wiping among employees
    this.validateDelegationAuthority(actor, targetUser.role.name, changedKeys);

    await this.dataSource.transaction(async (manager) => {
      const upRepo = manager.getRepository(UserPermission);
      await upRepo.delete({ userId: targetUser.id });

      if (items.length > 0) {
        const entities = items.map((item) => {
          const perm = permMap.get(item.permissionKey)!;
          return upRepo.create({
            userId: targetUser.id,
            permissionId: perm.id,
            granted: item.granted,
            grantedById: actor.id,
          });
        });
        await upRepo.save(entities);
      }
    });

    await this.invalidateUserPermissions(targetUser.id);
    const updatedEffective = await this.getEffectivePermissionKeys(
      targetUser.id,
      targetUser.roleId,
      targetUser.role.name,
    );

    await this.auditLogsService.record({
      actorUserId: actor.id,
      targetUserId: targetUser.id,
      action: 'PERMISSIONS_ASSIGNED',
      module: 'permissions',
      description: `Updated permissions for user ${targetUser.email}`,
      oldValues: { effectivePermissions: previousEffective },
      newValues: { effectivePermissions: updatedEffective },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return {
      userId: targetUser.id,
      role: targetUser.role.name,
      effectivePermissions: updatedEffective,
    };
  }

  async assignRolePermissions(
    actor: AuthenticatedUser,
    roleId: number,
    permissionKeys: string[],
    meta: RequestMeta,
  ) {
    if (actor.roleName !== RoleName.ADMIN) {
      throw new ForbiddenException('Only ADMIN can modify role permissions');
    }

    const role = await this.roleRepo.findOne({ where: { id: roleId } });
    if (!role) {
      throw new NotFoundException('Role not found');
    }

    if (role.name === RoleName.ADMIN) {
      throw new BadRequestException(
        'ADMIN role has unrestricted system access and cannot be restricted',
      );
    }

    const uniqueKeys = Array.from(new Set(permissionKeys));
    const permissions =
      uniqueKeys.length > 0
        ? await this.permissionRepo.find({
            where: { permissionKey: In(uniqueKeys) },
          })
        : [];

    if (permissions.length !== uniqueKeys.length) {
      const foundSet = new Set(permissions.map((p) => p.permissionKey));
      const missing = uniqueKeys.filter((k) => !foundSet.has(k));
      throw new BadRequestException(
        `Unknown permission keys: ${missing.join(', ')}`,
      );
    }

    const previousRolePerms = await this.rolePermissionRepo.find({
      where: { roleId: role.id },
      relations: ['permission'],
    });
    const oldKeys = previousRolePerms.map((rp) => rp.permission.permissionKey).sort();

    await this.dataSource.transaction(async (manager) => {
      const rpRepo = manager.getRepository(RolePermission);
      await rpRepo.delete({ roleId: role.id });

      if (permissions.length > 0) {
        const entities = permissions.map((perm) =>
          rpRepo.create({
            roleId: role.id,
            permissionId: perm.id,
            grantedById: actor.id,
          }),
        );
        await rpRepo.save(entities);
      }
    });

    await this.redisCache.delByPattern('perm:v2:user:*');

    const newKeys = permissions.map((p) => p.permissionKey).sort();

    await this.auditLogsService.record({
      actorUserId: actor.id,
      action: 'ROLE_PERMISSIONS_UPDATED',
      module: 'roles',
      description: `Updated permissions for role ${role.name}`,
      oldValues: { role: role.name, permissions: oldKeys },
      newValues: { role: role.name, permissions: newKeys },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return {
      role: {
        id: role.id,
        name: role.name,
      },
      permissions: newKeys,
    };
  }
}
