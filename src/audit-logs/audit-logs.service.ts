import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface.js';
import { AuditLog } from './entities/audit-log.entity.js';
import { AdminActivityRead } from './entities/admin-activity-read.entity.js';

export interface RecordAuditLogInput {
  actorUserId?: number | null;
  targetUserId?: number | null;
  action: string;
  module: string;
  description: string;
  oldValues?: Record<string, unknown> | null;
  newValues?: Record<string, unknown> | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordhash',
  'token',
  'accesstoken',
  'refreshtoken',
  'tokenhash',
  'secret',
  'csrf',
]);

function sanitizeAuditValues(
  values?: Record<string, unknown> | null,
): Record<string, unknown> | null {
  if (!values) {
    return null;
  }
  const sanitized: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(values)) {
    if (SENSITIVE_KEYS.has(key.toLowerCase())) {
      sanitized[key] = '[REDACTED]';
    } else {
      sanitized[key] = val;
    }
  }
  return sanitized;
}

@Injectable()
export class AuditLogsService {
  constructor(
    @InjectRepository(AuditLog)
    private readonly auditLogRepo: Repository<AuditLog>,
    @InjectRepository(AdminActivityRead)
    private readonly adminActivityReadRepo: Repository<AdminActivityRead>,
  ) { }

  async record(input: RecordAuditLogInput): Promise<AuditLog> {
    const entry = this.auditLogRepo.create({
      actorUserId: input.actorUserId ?? null,
      targetUserId: input.targetUserId ?? null,
      action: input.action,
      module: input.module,
      description: input.description,
      oldValues: sanitizeAuditValues(input.oldValues),
      newValues: sanitizeAuditValues(input.newValues),
      ipAddress: input.ipAddress ?? null,
      userAgent: input.userAgent ?? null,
    });
    return this.auditLogRepo.save(entry);
  }

  async findAll(options?: {
    page?: number;
    limit?: number;
    module?: string;
    action?: string;
    actorUserId?: number;
    targetUserId?: number;
  }) {
    const page = Math.max(1, options?.page ?? 1);
    const limit = Math.min(100, Math.max(1, options?.limit ?? 20));
    const qb = this.auditLogRepo
      .createQueryBuilder('log')
      .leftJoin('log.actorUser', 'actor')
      .leftJoin('log.targetUser', 'target')
      .addSelect(['actor.id', 'actor.fullName', 'actor.email'])
      .addSelect(['target.id', 'target.fullName', 'target.email'])
      .orderBy('log.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    if (options?.module) {
      qb.andWhere('log.module = :module', { module: options.module });
    }
    if (options?.action) {
      qb.andWhere('log.action = :action', { action: options.action });
    }
    if (options?.actorUserId) {
      qb.andWhere('log.actorUserId = :actorUserId', {
        actorUserId: options.actorUserId,
      });
    }
    if (options?.targetUserId) {
      qb.andWhere('log.targetUserId = :targetUserId', {
        targetUserId: options.targetUserId,
      });
    }

    const [items, total] = await qb.getManyAndCount();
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

  async findAgentActivity(adminId: number, options?: { page?: number; limit?: number }) {
    const page = Math.max(1, Math.trunc(options?.page ?? 1));
    const limit = Math.min(100, Math.max(1, Math.trunc(options?.limit ?? 20)));
    const monitoredRoles = ['AGENT', 'EMPLOYEE', 'STAR'];

    const qb = this.auditLogRepo.createQueryBuilder('log')
      .leftJoin('log.actorUser', 'actor')
      .leftJoin('actor.role', 'role')
      .addSelect(['actor.id', 'actor.fullName', 'actor.email', 'role.name'])
      .where('role.name IN (:...monitoredRoles)', { monitoredRoles })
      .andWhere("log.action NOT LIKE 'HTTP_%'")
      .andWhere('(log.actorUserId IS NULL OR log.actorUserId != :adminId)', { adminId })
      .orderBy('log.createdAt', 'DESC')
      .addOrderBy('log.id', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);
    const [logs, total] = await qb.getManyAndCount();
    const logIds = logs.map((log) => log.id);
    const reads = logIds.length
      ? await this.adminActivityReadRepo.find({ where: { adminId, auditLogId: In(logIds) } })
      : [];
    const readIds = new Set(reads.map((read) => read.auditLogId));
    const unreadCount = await this.auditLogRepo.createQueryBuilder('log')
      .innerJoin('log.actorUser', 'actor')
      .innerJoin('actor.role', 'role')
      .leftJoin(AdminActivityRead, 'activityRead', 'activityRead.auditLogId = log.id AND activityRead.adminId = :adminId', { adminId })
      .where('role.name IN (:...monitoredRoles)', { monitoredRoles })
      .andWhere("log.action NOT LIKE 'HTTP_%'")
      .andWhere('(log.actorUserId IS NULL OR log.actorUserId != :adminId)', { adminId })
      .andWhere('activityRead.id IS NULL')
      .getCount();

    return {
      items: logs.map((log) => ({ ...log, isRead: readIds.has(log.id) })),
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
      unreadCount,
    };
  }

  async markAgentActivityRead(admin: AuthenticatedUser, auditLogId: number) {
    const log = await this.auditLogRepo.findOne({ where: { id: auditLogId }, relations: ['actorUser', 'actorUser.role'] });
    if (!log) throw new NotFoundException('Activity notification not found');
    if (!['AGENT', 'EMPLOYEE', 'STAR'].includes(log.actorUser?.role?.name ?? '')) {
      throw new ForbiddenException('This activity was not performed by an agent or employee');
    }
    await this.adminActivityReadRepo.upsert({ adminId: admin.id, auditLogId }, ['adminId', 'auditLogId']);
    return { auditLogId, isRead: true };
  }

  async markAllAgentActivityRead(admin: AuthenticatedUser) {
    const monitoredRoles = ['AGENT', 'EMPLOYEE', 'STAR'];
    const unreadRows = await this.auditLogRepo
      .createQueryBuilder('log')
      .select('log.id', 'id')
      .innerJoin('log.actorUser', 'actor')
      .innerJoin('actor.role', 'role')
      .leftJoin(
        AdminActivityRead,
        'activityRead',
        'activityRead.auditLogId = log.id AND activityRead.adminId = :adminId',
        { adminId: admin.id },
      )
      .where('role.name IN (:...monitoredRoles)', { monitoredRoles })
      .andWhere("log.action NOT LIKE 'HTTP_%'")
      .andWhere('(log.actorUserId IS NULL OR log.actorUserId != :adminId)', {
        adminId: admin.id,
      })
      .andWhere('activityRead.id IS NULL')
      .getRawMany<{ id: number }>();

    if (unreadRows.length > 0) {
      await this.adminActivityReadRepo
        .createQueryBuilder()
        .insert()
        .into(AdminActivityRead)
        .values(
          unreadRows.map((row) => ({
            adminId: admin.id,
            auditLogId: Number(row.id),
          })),
        )
        .orIgnore()
        .execute();
    }

    return { markedCount: unreadRows.length };
  }
}
