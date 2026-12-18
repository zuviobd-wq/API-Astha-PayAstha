import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { hashPassword } from '../common/utils/password.util.js';
import { DataSource, In, IsNull, Repository } from 'typeorm';
import { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import { RoleName } from '../common/enums/role-name.enum.js';
import { UserStatus } from '../common/enums/user-status.enum.js';
import { AgentCategory } from '../common/enums/agent-category.enum.js';
import {
  NidDocumentSide,
  type UploadedNidDocuments,
} from '../common/interceptors/nid-document-upload.interceptor.js';
import { parseNidDocuments } from '../common/utils/nid-document.util.js';
import { formatMoney } from '../common/utils/decimal.util.js';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface.js';
import { Permission } from '../permissions/entities/permission.entity.js';
import { UserPermission } from '../permissions/entities/user-permission.entity.js';
import {
  PermissionsService,
  type RequestMeta,
} from '../permissions/permissions.service.js';
import { Role } from '../roles/entities/role.entity.js';
import { SessionsService } from '../sessions/sessions.service.js';
import type { CreateUserDto } from './dto/create-user.dto.js';
import type {
  UpdateMyProfileDto,
  UpdateUserDto,
} from './dto/update-user.dto.js';
import { User } from './entities/user.entity.js';
import { InvestmentPlan } from '../investment-plans/entities/investment-plan.entity.js';
import { PlanStatus } from '../common/enums/investment.enum.js';
import { AgentBalance } from '../mfs-commissions/entities/agent-balance.entity.js';

export { hashPassword };

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    @InjectRepository(Role)
    private readonly roleRepo: Repository<Role>,
    @InjectRepository(Permission)
    private readonly permissionRepo: Repository<Permission>,
    private readonly dataSource: DataSource,
    private readonly permissionsService: PermissionsService,
    private readonly sessionsService: SessionsService,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  private async resolveCategoryForUsers(categoryIds: Array<number | null | undefined>) {
    const uniqueIds = Array.from(
      new Set(
        categoryIds.filter((id): id is number => typeof id === 'number' && id > 0),
      ),
    );
    const map = new Map<number, InvestmentPlan>();
    if (
      uniqueIds.length === 0 ||
      typeof this.dataSource?.getRepository !== 'function'
    ) {
      return map;
    }
    const categories = await this.dataSource
      .getRepository(InvestmentPlan)
      .find({ where: { id: In(uniqueIds) } });
    for (const category of categories) {
      map.set(category.id, category);
    }
    return map;
  }

  private async resolveReferrersForUsers(
    referrerIds: Array<number | null | undefined>,
  ) {
    const uniqueIds = Array.from(
      new Set(
        referrerIds.filter((id): id is number => typeof id === 'number' && id > 0),
      ),
    );
    const map = new Map<
      number,
      { id: number; fullName: string; referralCode: string | null }
    >();
    if (uniqueIds.length === 0 || typeof this.userRepo?.find !== 'function') {
      return map;
    }
    const referrers = await this.userRepo.find({
      where: { id: In(uniqueIds) },
      select: ['id', 'fullName', 'referralCode'],
    });
    for (const ref of referrers) {
      map.set(ref.id, {
        id: ref.id,
        fullName: ref.fullName,
        referralCode: ref.referralCode ?? null,
      });
    }
    return map;
  }

  private formatPublicUser(
    user: User,
    permissions: string[],
    category?: InvestmentPlan | null,
    referredBy?: {
      id: number;
      fullName: string;
      referralCode: string | null;
    } | null,
  ) {
    const isCatA = user.agentCategory === AgentCategory.A;
    const isCatB = user.agentCategory === AgentCategory.B;
    const categoryDaily = category?.dailyCommissionRate ?? null;
    const categoryCashIn = category?.cashInRate ?? null;
    const categoryCashOut = category?.cashOutRate ?? null;
    const customDaily = user.customDailyCommissionRate ?? null;
    const customCashIn = user.customCashInRate ?? null;
    const customCashOut = user.customCashOutRate ?? null;

    return {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      phone: user.phone,
      telegram: user.telegram ?? null,
      referralCode: user.referralCode ?? null,
      referredByAgentId: user.referredByAgentId ?? null,
      referredByCode: referredBy?.referralCode ?? null,
      referredByName: referredBy?.fullName ?? null,
      profileImage: user.profileImage,
      nidNumber: user.nidNumber ?? null,
      hasNidFrontImage: Boolean(user.nidFrontImageMimeType),
      hasNidBackImage: Boolean(user.nidBackImageMimeType),
      businessName: user.businessName ?? null,
      agentCategory: user.agentCategory ?? null,
      agentCategoryId: user.agentCategoryId ?? null,
      agentCategoryName: category?.name ?? null,
      customDailyCommissionRate: customDaily,
      customCashInRate: customCashIn,
      customCashOutRate: customCashOut,
      categoryDailyCommissionRate: categoryDaily,
      categoryCashInRate: categoryCashIn,
      categoryCashOutRate: categoryCashOut,
      effectiveDailyCommissionRate: isCatA
        ? (customDaily ?? categoryDaily)
        : null,
      effectiveCashInRate: isCatB
        ? (customCashIn ?? categoryCashIn)
        : isCatA
          ? '0.00'
          : null,
      effectiveCashOutRate: isCatB
        ? (customCashOut ?? categoryCashOut)
        : isCatA
          ? '0.00'
          : null,
      securityDepositAmount: user.securityDepositAmount ?? null,
      securityDepositApprovedAt: user.securityDepositApprovedAt ?? null,
      address: user.address ?? null,
      role: user.role
        ? {
            id: user.role.id,
            name: user.role.name,
          }
        : null,
      status: user.status,
      isEmailVerified: user.isEmailVerified,
      permissions,
      metadata: {
        createdAt: user.createdAt,
        createdBy: user.createdBy
          ? { id: user.createdBy.id, name: user.createdBy.fullName }
          : null,
        createdIp: user.createdIp ?? null,
        updatedAt: user.updatedAt,
        updatedBy: user.updatedBy
          ? { id: user.updatedBy.id, name: user.updatedBy.fullName }
          : null,
        updatedIp: user.updatedIp ?? null,
        lastLoginAt: user.lastLoginAt ?? null,
        lastLoginIp: user.lastLoginIp ?? null,
        lastLoginUserAgent: user.lastLoginUserAgent ?? null,
      },
    };
  }

  async getMe(userId: number) {
    const user = await this.userRepo.findOne({
      where: { id: userId },
      relations: ['role', 'createdBy', 'updatedBy'],
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    const [permissions, categoryMap, referrerMap] = await Promise.all([
      this.permissionsService.getEffectivePermissionKeys(
        user.id,
        user.roleId,
        user.role.name,
      ),
      this.resolveCategoryForUsers([user.agentCategoryId]),
      this.resolveReferrersForUsers([user.referredByAgentId]),
    ]);

    return this.formatPublicUser(
      user,
      permissions,
      user.agentCategoryId ? categoryMap.get(user.agentCategoryId) ?? null : null,
      user.referredByAgentId
        ? referrerMap.get(user.referredByAgentId) ?? null
        : null,
    );
  }

  async updateMyProfile(
    actor: AuthenticatedUser,
    dto: UpdateMyProfileDto,
    meta: RequestMeta,
    nidDocuments?: UploadedNidDocuments,
  ) {
    const user = await this.userRepo.findOne({
      where: { id: actor.id },
      relations: ['role'],
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    const oldValues: Record<string, unknown> = {
      fullName: user.fullName,
      phone: user.phone,
      telegram: user.telegram,
      profileImage: user.profileImage,
      nidNumber: user.nidNumber,
      businessName: user.businessName,
      address: user.address,
    };

    if (dto.fullName !== undefined) {
      const trimmed = dto.fullName.trim();
      if (!trimmed) {
        throw new BadRequestException('Full name cannot be empty');
      }
      user.fullName = trimmed;
    }

    if (dto.phone !== undefined) {
      const normalizedPhone = dto.phone?.trim() || null;
      if (normalizedPhone !== user.phone) {
        if (user.phone) {
          throw new ForbiddenException(
            'Phone number is locked and cannot be changed. Contact support for assistance.',
          );
        }
        if (normalizedPhone !== null) {
          const existingPhone = await this.userRepo.findOne({
            where: { phone: normalizedPhone },
            withDeleted: true,
          });
          if (existingPhone && existingPhone.id !== user.id) {
            throw new ConflictException('Phone number is already in use');
          }
        }
        user.phone = normalizedPhone;
      }
    }

    if (dto.profileImage !== undefined) {
      const normalizedImage = dto.profileImage?.trim() || null;
      if (normalizedImage && !/^(https?:\/\/|\/)/i.test(normalizedImage)) {
        throw new BadRequestException('Profile image must be a valid HTTP(S) URL or path');
      }
      user.profileImage = normalizedImage;
    }

    if (dto.nidNumber !== undefined) {
      const normalizedNid = dto.nidNumber?.trim() || null;
      if (normalizedNid !== user.nidNumber) {
        if (user.nidNumber) {
          throw new ForbiddenException(
            'NID number is locked and cannot be changed. Contact support for assistance.',
          );
        }
        if (normalizedNid) {
          const existingNid = await this.userRepo.findOne({
            where: { nidNumber: normalizedNid },
            withDeleted: true,
          });
          if (existingNid && existingNid.id !== user.id) {
            throw new ConflictException('NID number is already in use');
          }
        }
        user.nidNumber = normalizedNid;
      }
    }

    if (dto.businessName !== undefined) {
      user.businessName = dto.businessName?.trim() || null;
    }

    if (dto.telegram !== undefined) {
      const normalizedTelegram = dto.telegram?.trim() || null;
      if (normalizedTelegram !== user.telegram) {
        if (user.telegram) {
          throw new ForbiddenException(
            'Telegram contact is locked and cannot be changed. Contact support for assistance.',
          );
        }
        user.telegram = normalizedTelegram;
      }
    }

    const storedNidDocuments = parseNidDocuments(nidDocuments);
    if (storedNidDocuments.nidFrontImage) {
      if (user.nidFrontImageMimeType) {
        throw new ForbiddenException(
          'NID front image is already submitted and cannot be replaced.',
        );
      }
      user.nidFrontImage = storedNidDocuments.nidFrontImage;
      user.nidFrontImageMimeType = storedNidDocuments.nidFrontImageMimeType ?? null;
    }
    if (storedNidDocuments.nidBackImage) {
      if (user.nidBackImageMimeType) {
        throw new ForbiddenException(
          'NID back image is already submitted and cannot be replaced.',
        );
      }
      user.nidBackImage = storedNidDocuments.nidBackImage;
      user.nidBackImageMimeType = storedNidDocuments.nidBackImageMimeType ?? null;
    }

    if (dto.address !== undefined) {
      user.address = dto.address?.trim() || null;
    }

    user.updatedById = actor.id;
    user.updatedIp = meta.ipAddress;
    user.updatedUserAgent = meta.userAgent;

    try {
      await this.userRepo.save(user);
    } catch (error) {
      const code =
        (error as { code?: string; driverError?: { code?: string } })?.code ??
        (error as { driverError?: { code?: string } })?.driverError?.code;
      if (code === '23505') {
        throw new ConflictException('Phone number or NID number is already in use');
      }
      throw error;
    }

    await this.auditLogsService.record({
      actorUserId: actor.id,
      targetUserId: user.id,
      action: 'PROFILE_UPDATED',
      module: 'users',
      description: `User ${user.email} updated own profile`,
      oldValues,
      newValues: {
        fullName: user.fullName,
        phone: user.phone,
        profileImage: user.profileImage,
        nidNumber: user.nidNumber,
        businessName: user.businessName,
        address: user.address,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return this.getMe(user.id);
  }

  async createUser(
    actor: AuthenticatedUser,
    dto: CreateUserDto,
    meta: RequestMeta,
    nidDocuments?: UploadedNidDocuments,
  ) {
    // Enforce role creation authority
    if (actor.roleName !== RoleName.ADMIN) {
      if (dto.role !== RoleName.EMPLOYEE) {
        throw new ForbiddenException(
          'Only ADMIN can create ADMIN, AGENT, or STAR accounts',
        );
      }
      const actorPerms = new Set(actor.permissions);
      if (!actorPerms.has('employees.create')) {
        throw new ForbiddenException(
          'You do not have permission to create employee accounts',
        );
      }
    }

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

    let targetRole = await this.roleRepo.findOne({
      where: { name: dto.role },
    });
    if (!targetRole && Object.values(RoleName).includes(dto.role)) {
      targetRole = await this.roleRepo.save(
        this.roleRepo.create({
          name: dto.role,
          description: `${dto.role} system role`,
        }),
      );
    }
    if (!targetRole) {
      throw new BadRequestException(`Role "${dto.role}" does not exist`);
    }
    if (
      [RoleName.AGENT, RoleName.STAR].includes(targetRole.name as RoleName) &&
      !dto.agentCategory
    ) {
      throw new BadRequestException('Agent category must be selected');
    }

    const requestedPermissions = dto.permissions ?? [];
    if (requestedPermissions.length > 0) {
      const grantedKeys = requestedPermissions
        .filter((p) => p.granted)
        .map((p) => p.permissionKey);
      this.permissionsService.validateDelegationAuthority(
        actor,
        targetRole.name,
        grantedKeys,
      );
    }

    const storedNidDocuments = parseNidDocuments(nidDocuments);

    const uniqueKeys = Array.from(
      new Set(requestedPermissions.map((p) => p.permissionKey)),
    );
    await this.permissionsService.ensureCatalogPermissionsExist(uniqueKeys);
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

    const passwordHash = await hashPassword(dto.password);

    const savedUser = await this.dataSource.transaction(async (manager) => {
      const uRepo = manager.getRepository(User);
      const upRepo = manager.getRepository(UserPermission);
      const isAgent = [RoleName.AGENT, RoleName.STAR].includes(targetRole.name as RoleName);
      const category = isAgent && dto.categoryId ? await manager.getRepository(InvestmentPlan).findOne({ where: { id: dto.categoryId, status: PlanStatus.ACTIVE, deletedAt: IsNull() } }) : null;
      if (isAgent && (!category || String(category.categoryTier) !== dto.agentCategory)) {
        throw new BadRequestException('Select an active service category that matches the agent tier');
      }

      const newUser = uRepo.create({
        fullName: dto.fullName.trim(),
        email: normalizedEmail,
        phone: dto.phone ?? null,
        password: passwordHash,
        profileImage: dto.profileImage ?? null,
        nidNumber: dto.nidNumber?.trim() || null,
        ...storedNidDocuments,
        businessName: dto.businessName?.trim() || null,
        address: dto.address?.trim() || null,
        agentCategory: isAgent
          ? dto.agentCategory!
          : null,
        agentCategoryId: isAgent ? category!.id : null,
        roleId: targetRole.id,
        status: dto.status ?? UserStatus.ACTIVE,
        createdById: actor.id,
        createdIp: meta.ipAddress,
        createdUserAgent: meta.userAgent,
        updatedById: actor.id,
        updatedIp: meta.ipAddress,
        updatedUserAgent: meta.userAgent,
      });

      const created = await uRepo.save(newUser);

      if (requestedPermissions.length > 0) {
        const permEntities = requestedPermissions.map((item) =>
          upRepo.create({
            userId: created.id,
            permissionId: permMap.get(item.permissionKey)!.id,
            granted: item.granted,
            grantedById: actor.id,
          }),
        );
        await upRepo.save(permEntities);
      }

      return created;
    });

    await this.auditLogsService.record({
      actorUserId: actor.id,
      targetUserId: savedUser.id,
      action: 'USER_CREATED',
      module: 'users',
      description: `Created ${targetRole.name} user ${savedUser.email}`,
      newValues: {
        id: savedUser.id,
        email: savedUser.email,
        role: targetRole.name,
        status: savedUser.status,
        assignedPermissions: requestedPermissions,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return this.getMe(savedUser.id);
  }

  async findAll(
    actor: AuthenticatedUser,
    options?: { page?: number; limit?: number; role?: RoleName; status?: UserStatus },
  ) {
    const page = Math.max(1, options?.page ?? 1);
    const limit = Math.min(100, Math.max(1, options?.limit ?? 20));

    const qb = this.userRepo
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.role', 'role')
      .leftJoin('user.createdBy', 'createdBy')
      .leftJoin('user.updatedBy', 'updatedBy')
      .addSelect(['createdBy.id', 'createdBy.fullName'])
      .addSelect(['updatedBy.id', 'updatedBy.fullName'])
      .orderBy('user.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    // Agents / STAR accounts must never list other users under any circumstance.
    if (actor.roleName === RoleName.AGENT || actor.roleName === RoleName.STAR) {
      throw new ForbiddenException('You do not have permission to view other users');
    }

    // Non-admin users can only view EMPLOYEE (with employees.view) or AGENT/STAR (EMPLOYEE with users.view)
    if (actor.roleName !== RoleName.ADMIN) {
      const actorPerms = new Set(actor.permissions);
      const allowedRoles: RoleName[] = [];
      if (actorPerms.has('employees.view')) {
        allowedRoles.push(RoleName.EMPLOYEE);
      }
      if (actor.roleName === RoleName.EMPLOYEE && actorPerms.has('users.view')) {
        allowedRoles.push(RoleName.AGENT, RoleName.STAR);
      }
      if (allowedRoles.length === 0) {
        throw new ForbiddenException('You do not have permission to view users');
      }
      if (options?.role) {
        if (!allowedRoles.includes(options.role)) {
          throw new ForbiddenException('You are not authorized to view this user role');
        }
        qb.andWhere('role.name = :roleName', { roleName: options.role });
      } else {
        qb.andWhere('role.name IN (:...allowedRoles)', { allowedRoles });
      }
    } else if (options?.role) {
      qb.andWhere('role.name = :roleName', { roleName: options.role });
    }

    if (options?.status) {
      qb.andWhere('user.status = :status', { status: options.status });
    }

    const [users, total] = await qb.getManyAndCount();
    const [categoryMap, referrerMap] = await Promise.all([
      this.resolveCategoryForUsers(users.map((u) => u.agentCategoryId)),
      this.resolveReferrersForUsers(users.map((u) => u.referredByAgentId)),
    ]);
    const items = await Promise.all(
      users.map(async (u) => {
        const perms = await this.permissionsService.getEffectivePermissionKeys(
          u.id,
          u.roleId,
          u.role.name,
        );
        return this.formatPublicUser(
          u,
          perms,
          u.agentCategoryId ? categoryMap.get(u.agentCategoryId) ?? null : null,
          u.referredByAgentId
            ? referrerMap.get(u.referredByAgentId) ?? null
            : null,
        );
      }),
    );

    return {
      items,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async findById(actor: AuthenticatedUser, id: number) {
    const user = await this.userRepo.findOne({
      where: { id },
      relations: ['role', 'createdBy', 'updatedBy'],
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    if (
      (actor.roleName === RoleName.AGENT || actor.roleName === RoleName.STAR) &&
      actor.id !== user.id
    ) {
      throw new ForbiddenException('You are not authorized to view another user');
    }

    if (actor.roleName !== RoleName.ADMIN && actor.id !== user.id) {
      const actorPerms = new Set(actor.permissions);
      const canViewEmployee =
        user.role.name === RoleName.EMPLOYEE && actorPerms.has('employees.view');
      const canViewAgent =
        actor.roleName === RoleName.EMPLOYEE &&
        [RoleName.AGENT, RoleName.STAR].includes(user.role.name as RoleName) &&
        actorPerms.has('users.view');
      if (!canViewEmployee && !canViewAgent) {
        throw new ForbiddenException('You are not authorized to view this user');
      }
    }

    const [permissions, categoryMap, referrerMap] = await Promise.all([
      this.permissionsService.getEffectivePermissionKeys(
        user.id,
        user.roleId,
        user.role.name,
      ),
      this.resolveCategoryForUsers([user.agentCategoryId]),
      this.resolveReferrersForUsers([user.referredByAgentId]),
    ]);
    return this.formatPublicUser(
      user,
      permissions,
      user.agentCategoryId ? categoryMap.get(user.agentCategoryId) ?? null : null,
      user.referredByAgentId
        ? referrerMap.get(user.referredByAgentId) ?? null
        : null,
    );
  }

  async getNidDocument(
    actor: AuthenticatedUser,
    id: number,
    side: NidDocumentSide,
  ) {
    if (actor.roleName !== RoleName.ADMIN) {
      throw new ForbiddenException('You are not authorized to view NID images');
    }

    const user = await this.userRepo.findOne({
      where: { id },
      select: {
        id: true,
        roleId: true,
        nidFrontImage: true,
        nidFrontImageMimeType: true,
        nidBackImage: true,
        nidBackImageMimeType: true,
      },
      relations: ['role'],
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }
    if (![RoleName.AGENT, RoleName.STAR].includes(user.role.name as RoleName)) {
      throw new NotFoundException('NID image not found');
    }

    const buffer =
      side === NidDocumentSide.FRONT ? user.nidFrontImage : user.nidBackImage;
    const mimeType =
      side === NidDocumentSide.FRONT
        ? user.nidFrontImageMimeType
        : user.nidBackImageMimeType;
    if (!buffer || !mimeType) {
      throw new NotFoundException('NID image not found');
    }

    return { buffer, mimeType };
  }

  async getMyNidDocument(userId: number, side: NidDocumentSide) {
    const user = await this.userRepo.findOne({
      where: { id: userId },
      select: {
        id: true,
        nidFrontImage: true,
        nidFrontImageMimeType: true,
        nidBackImage: true,
        nidBackImageMimeType: true,
      },
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }
    const buffer =
      side === NidDocumentSide.FRONT ? user.nidFrontImage : user.nidBackImage;
    const mimeType =
      side === NidDocumentSide.FRONT
        ? user.nidFrontImageMimeType
        : user.nidBackImageMimeType;
    if (!buffer || !mimeType) {
      throw new NotFoundException('NID image not found');
    }
    return { buffer, mimeType };
  }

  private async ensureNotLastActiveAdmin(targetUser: User): Promise<void> {
    if (targetUser.role.name !== RoleName.ADMIN) {
      return;
    }

    const activeAdminCount = await this.userRepo
      .createQueryBuilder('u')
      .innerJoin('u.role', 'r')
      .where('r.name = :adminRole', { adminRole: RoleName.ADMIN })
      .andWhere('u.status = :activeStatus', { activeStatus: UserStatus.ACTIVE })
      .andWhere('u.deletedAt IS NULL')
      .getCount();

    if (activeAdminCount <= 1 && targetUser.status === UserStatus.ACTIVE) {
      throw new BadRequestException(
        'Cannot deactivate, demote, or delete the last active ADMIN account',
      );
    }
  }

  async updateUser(
    actor: AuthenticatedUser,
    id: number,
    dto: UpdateUserDto,
    meta: RequestMeta,
    nidDocuments?: UploadedNidDocuments,
  ) {
    const user = await this.userRepo.findOne({
      where: { id },
      relations: ['role'],
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    if (actor.roleName !== RoleName.ADMIN) {
      const actorPerms = new Set(actor.permissions);
      const canUpdateEmployee =
        user.role.name === RoleName.EMPLOYEE && actorPerms.has('employees.update');
      const canUpdateAgent =
        actor.roleName === RoleName.EMPLOYEE &&
        [RoleName.AGENT, RoleName.STAR].includes(user.role.name as RoleName) &&
        actorPerms.has('users.update');
      if (!canUpdateEmployee && !canUpdateAgent) {
        throw new ForbiddenException(
          'You are not authorized to update this user',
        );
      }
      if (dto.role && dto.role !== user.role.name) {
        throw new ForbiddenException('Only ADMIN can change user roles');
      }
    }

    const storedNidDocuments = parseNidDocuments(nidDocuments);
    Object.assign(user, storedNidDocuments);

    const oldValues: Record<string, unknown> = {
      fullName: user.fullName,
      phone: user.phone,
      role: user.role.name,
      agentCategory: user.agentCategory,
      customDailyCommissionRate: user.customDailyCommissionRate ?? null,
      customCashInRate: user.customCashInRate ?? null,
      customCashOutRate: user.customCashOutRate ?? null,
    };

    if (dto.phone !== undefined && dto.phone !== user.phone) {
      if (dto.phone !== null) {
        const existingPhone = await this.userRepo.findOne({
          where: { phone: dto.phone },
          withDeleted: true,
        });
        if (existingPhone && existingPhone.id !== user.id) {
          throw new ConflictException('Phone number is already in use');
        }
      }
      user.phone = dto.phone;
    }

    if (dto.fullName !== undefined) {
      user.fullName = dto.fullName.trim();
    }
    if (dto.profileImage !== undefined) {
      user.profileImage = dto.profileImage;
    }
    if (dto.nidNumber !== undefined) {
      const normalizedNid = dto.nidNumber ? dto.nidNumber.trim() : null;
      if (normalizedNid && normalizedNid !== user.nidNumber) {
        const existingNid = await this.userRepo.findOne({
          where: { nidNumber: normalizedNid },
          withDeleted: true,
        });
        if (existingNid && existingNid.id !== user.id) {
          throw new ConflictException('NID number is already in use');
        }
      }
      user.nidNumber = normalizedNid;
    }
    if (dto.businessName !== undefined) {
      user.businessName = dto.businessName ? dto.businessName.trim() : null;
    }
    if (dto.address !== undefined) {
      user.address = dto.address ? dto.address.trim() : null;
    }

    if (dto.agentCategory !== undefined) {
      if (![RoleName.AGENT, RoleName.STAR].includes(user.role.name as RoleName) && dto.role !== RoleName.AGENT && dto.role !== RoleName.STAR) {
        throw new BadRequestException('Only agents can have an agent category');
      }
      if (dto.agentCategory !== user.agentCategory && dto.categoryId === undefined) {
        throw new BadRequestException('Select the service category when changing an agent category');
      }
      user.agentCategory = dto.agentCategory;
    }
    if (dto.categoryId !== undefined) {
      if (![RoleName.AGENT, RoleName.STAR].includes(user.role.name as RoleName) && dto.role !== RoleName.AGENT && dto.role !== RoleName.STAR) throw new BadRequestException('Only agents can be assigned an agent service category');
      const category = await this.dataSource.getRepository(InvestmentPlan).findOne({ where: { id: dto.categoryId, status: PlanStatus.ACTIVE, deletedAt: IsNull() } });
      const nextTier = dto.agentCategory ?? user.agentCategory;
      if (!category || String(category.categoryTier) !== nextTier) throw new BadRequestException('Select an active service category that matches the agent tier');
      if (user.agentCategoryId !== category.id) {
        const balance = await this.dataSource.getRepository(AgentBalance).findOne({
          where: { agentId: user.id },
        });
        if (
          balance &&
          (Number(balance.balance) > 0 || Number(balance.reservedBalance) > 0)
        ) {
          throw new ConflictException(
            'Cannot change agent category while agent has a non-zero or reserved balance. Settle or return the balance first.',
          );
        }
        user.agentCategoryId = category.id;
        user.securityDepositAmount = null;
        user.securityDepositApprovedAt = null;
        user.customDailyCommissionRate = null;
        user.customCashInRate = null;
        user.customCashOutRate = null;
      }
    }

    if (
      dto.customDailyCommissionRate !== undefined ||
      dto.customCashInRate !== undefined ||
      dto.customCashOutRate !== undefined
    ) {
      if (
        actor.roleName !== RoleName.ADMIN &&
        !actor.permissions.includes('commissions.manage')
      ) {
        throw new ForbiddenException(
          'You are not authorized to change agent commission rates',
        );
      }
      const targetRole = dto.role ?? (user.role.name as RoleName);
      if (![RoleName.AGENT, RoleName.STAR].includes(targetRole)) {
        throw new BadRequestException(
          'Only agents can have custom commission rates',
        );
      }
      if (dto.customDailyCommissionRate !== undefined) {
        user.customDailyCommissionRate =
          dto.customDailyCommissionRate === null
            ? null
            : formatMoney(dto.customDailyCommissionRate);
      }
      if (dto.customCashInRate !== undefined) {
        user.customCashInRate =
          dto.customCashInRate === null
            ? null
            : formatMoney(dto.customCashInRate);
      }
      if (dto.customCashOutRate !== undefined) {
        user.customCashOutRate =
          dto.customCashOutRate === null
            ? null
            : formatMoney(dto.customCashOutRate);
      }
    }

    if (dto.role !== undefined && dto.role !== user.role.name) {
      await this.ensureNotLastActiveAdmin(user);
      const newRole = await this.roleRepo.findOne({
        where: { name: dto.role },
      });
      if (!newRole) {
        throw new BadRequestException(`Role "${dto.role}" not found`);
      }
      const wasAgentRole = [RoleName.AGENT, RoleName.STAR].includes(
        user.role.name as RoleName,
      );
      const willBeAgentRole = [RoleName.AGENT, RoleName.STAR].includes(
        newRole.name as RoleName,
      );
      if (wasAgentRole && !willBeAgentRole) {
        const balance = await this.dataSource.getRepository(AgentBalance).findOne({
          where: { agentId: user.id },
        });
        if (
          balance &&
          (Number(balance.balance) > 0 || Number(balance.reservedBalance) > 0)
        ) {
          throw new ConflictException(
            'Cannot demote agent while agent has a non-zero or reserved balance. Settle or return the balance first.',
          );
        }
      }
      user.roleId = newRole.id;
      user.role = newRole;
      if (!willBeAgentRole) {
        user.agentCategory = null;
        user.agentCategoryId = null;
        user.securityDepositAmount = null;
        user.securityDepositApprovedAt = null;
        user.customDailyCommissionRate = null;
        user.customCashInRate = null;
        user.customCashOutRate = null;
      } else if (!user.agentCategory || !user.agentCategoryId) {
        throw new BadRequestException(
          'Select an active service category and agent category when assigning an agent role',
        );
      }
    }

    user.updatedById = actor.id;
    user.updatedIp = meta.ipAddress;
    user.updatedUserAgent = meta.userAgent;

    await this.userRepo.save(user);
    await this.permissionsService.invalidateUserPermissions(user.id);

    await this.auditLogsService.record({
      actorUserId: actor.id,
      targetUserId: user.id,
      action: 'USER_UPDATED',
      module: 'users',
      description: `Updated user ${user.email}`,
      oldValues,
      newValues: {
        fullName: user.fullName,
        phone: user.phone,
        role: user.role.name,
        agentCategory: user.agentCategory,
        customDailyCommissionRate: user.customDailyCommissionRate ?? null,
        customCashInRate: user.customCashInRate ?? null,
        customCashOutRate: user.customCashOutRate ?? null,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return this.getMe(user.id);
  }

  async updateUserStatus(
    actor: AuthenticatedUser,
    id: number,
    status: UserStatus,
    meta: RequestMeta,
  ) {
    const user = await this.userRepo.findOne({
      where: { id },
      relations: ['role'],
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    if (actor.roleName !== RoleName.ADMIN) {
      const actorPerms = new Set(actor.permissions);
      const canUpdateEmployee =
        user.role.name === RoleName.EMPLOYEE && actorPerms.has('employees.update');
      const canUpdateAgent =
        actor.roleName === RoleName.EMPLOYEE &&
        [RoleName.AGENT, RoleName.STAR].includes(user.role.name as RoleName) &&
        actorPerms.has('users.update');
      if (!canUpdateEmployee && !canUpdateAgent) {
        throw new ForbiddenException(
          'You are not authorized to change this user status',
        );
      }
    }

    if (actor.id === user.id && status !== UserStatus.ACTIVE) {
      throw new BadRequestException('You cannot deactivate your own account');
    }

    if (status !== UserStatus.ACTIVE) {
      await this.ensureNotLastActiveAdmin(user);
    }

    const oldStatus = user.status;
    user.status = status;
    user.updatedById = actor.id;
    user.updatedIp = meta.ipAddress;
    user.updatedUserAgent = meta.userAgent;

    await this.userRepo.save(user);
    await this.permissionsService.invalidateUserPermissions(user.id);

    if (status !== UserStatus.ACTIVE) {
      await this.sessionsService.revokeAllUserSessions(user.id);
    }

    await this.auditLogsService.record({
      actorUserId: actor.id,
      targetUserId: user.id,
      action:
        status === UserStatus.ACTIVE ? 'USER_ACTIVATED' : 'USER_DEACTIVATED',
      module: 'users',
      description: `Changed status for ${user.email} from ${oldStatus} to ${status}`,
      oldValues: { status: oldStatus },
      newValues: { status },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return this.getMe(user.id);
  }

  async softDeleteUser(
    actor: AuthenticatedUser,
    id: number,
    meta: RequestMeta,
  ) {
    const user = await this.userRepo.findOne({
      where: { id, deletedAt: IsNull() },
      relations: ['role'],
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    if (actor.roleName !== RoleName.ADMIN) {
      const actorPerms = new Set(actor.permissions);
      const canDeleteEmployee =
        user.role.name === RoleName.EMPLOYEE && actorPerms.has('employees.delete');
      const canDeleteAgent =
        actor.roleName === RoleName.EMPLOYEE &&
        [RoleName.AGENT, RoleName.STAR].includes(user.role.name as RoleName) &&
        actorPerms.has('users.delete');
      if (!canDeleteEmployee && !canDeleteAgent) {
        throw new ForbiddenException(
          'You are not authorized to delete this user',
        );
      }
    }

    if (actor.id === user.id) {
      throw new BadRequestException('You cannot delete your own account');
    }

    await this.ensureNotLastActiveAdmin(user);

    user.updatedById = actor.id;
    user.updatedIp = meta.ipAddress;
    user.updatedUserAgent = meta.userAgent;
    user.status = UserStatus.INACTIVE;
    await this.userRepo.save(user);
    await this.permissionsService.invalidateUserPermissions(user.id);
    await this.userRepo.softDelete(user.id);
    await this.sessionsService.revokeAllUserSessions(user.id);

    await this.auditLogsService.record({
      actorUserId: actor.id,
      targetUserId: user.id,
      action: 'USER_DELETED',
      module: 'users',
      description: `Soft-deleted user ${user.email}`,
      oldValues: { email: user.email, role: user.role.name },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return { id: user.id, deleted: true };
  }
}
