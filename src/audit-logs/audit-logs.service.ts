import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditLog } from './entities/audit-log.entity.js';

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
  ) {}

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
}
