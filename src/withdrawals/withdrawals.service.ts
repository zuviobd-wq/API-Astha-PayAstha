import { basename } from 'node:path';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Decimal } from 'decimal.js';
import { DataSource, Repository } from 'typeorm';
import { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import {
  CommissionModelType,
  LedgerEntryType,
  WithdrawalStatus,
} from '../common/enums/investment.enum.js';
import { RoleName } from '../common/enums/role-name.enum.js';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface.js';
import { formatMoney, toDecimal } from '../common/utils/decimal.util.js';
import { CommissionLedger } from '../commissions/entities/commission-ledger.entity.js';
import {
  isValidTransactionMessageImage,
  type TransactionMessageFile,
} from '../mfs-commissions/utils/mfs-attachment.util.js';
import { User } from '../users/entities/user.entity.js';
import type { RequestMeta } from '../permissions/permissions.service.js';
import type { CreateWithdrawalDto } from './dto/withdrawal.dto.js';
import { WithdrawalSetting } from './entities/withdrawal-setting.entity.js';
import { Withdrawal } from './entities/withdrawal.entity.js';
import { assertSecurityDepositApproved } from '../security-deposits/security-deposit-access.js';

export const WITHDRAWAL_WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

export function getDhakaWeekdayIndex(date: Date = new Date()): number {
  // Asia/Dhaka is permanently UTC+6 (no daylight saving time).
  const dhakaMs = date.getTime() + 6 * 60 * 60 * 1000;
  return new Date(dhakaMs).getUTCDay();
}

export function isWithdrawalDayMatching(
  allowedDayIndex: number,
  date: Date = new Date(),
): boolean {
  return getDhakaWeekdayIndex(date) === allowedDayIndex;
}

export function isWithdrawalDaySunday(date: Date = new Date()): boolean {
  return isWithdrawalDayMatching(0, date);
}

@Injectable()
export class WithdrawalsService {
  constructor(
    @InjectRepository(Withdrawal)
    private readonly withdrawalRepo: Repository<Withdrawal>,
    private readonly dataSource: DataSource,
    private readonly auditLogsService: AuditLogsService,
    @Optional()
    @InjectRepository(WithdrawalSetting)
    private readonly settingRepo?: Repository<WithdrawalSetting>,
  ) {}

  async getWithdrawalSchedule(): Promise<{
    withdrawalDayIndex: number;
    withdrawalDay: string;
    timezone: string;
    updatedAt: Date | null;
  }> {
    let dayIndex = 0;
    let updatedAt: Date | null = null;
    if (this.settingRepo) {
      try {
        const setting = await this.settingRepo.findOne({ where: { id: 1 } });
        if (
          setting &&
          Number.isInteger(setting.withdrawalDayIndex) &&
          setting.withdrawalDayIndex >= 0 &&
          setting.withdrawalDayIndex <= 6
        ) {
          dayIndex = setting.withdrawalDayIndex;
          updatedAt = setting.updatedAt ?? null;
        }
      } catch {
        // Fallback safely to Sunday if settings table is not yet migrated
      }
    }
    return {
      withdrawalDayIndex: dayIndex,
      withdrawalDay: WITHDRAWAL_WEEKDAYS[dayIndex] ?? 'Sunday',
      timezone: 'Asia/Dhaka',
      updatedAt,
    };
  }

  async updateWithdrawalSchedule(
    actor: AuthenticatedUser,
    withdrawalDayIndex: number,
    meta: RequestMeta,
  ) {
    if (
      !Number.isInteger(withdrawalDayIndex) ||
      withdrawalDayIndex < 0 ||
      withdrawalDayIndex > 6
    ) {
      throw new BadRequestException('Invalid weekday index (must be 0 to 6)');
    }

    const previous = await this.getWithdrawalSchedule();
    if (this.settingRepo) {
      await this.settingRepo.upsert(
        {
          id: 1,
          withdrawalDayIndex,
          updatedByUserId: actor.id,
        },
        ['id'],
      );
    }

    const nextDay = WITHDRAWAL_WEEKDAYS[withdrawalDayIndex] ?? 'Sunday';
    await this.auditLogsService.record({
      actorUserId: actor.id,
      action: 'WITHDRAWAL_SCHEDULE_UPDATED',
      module: 'withdrawals',
      description: `Updated weekly commission withdrawal day from ${previous.withdrawalDay} to ${nextDay}`,
      oldValues: {
        withdrawalDayIndex: previous.withdrawalDayIndex,
        withdrawalDay: previous.withdrawalDay,
      },
      newValues: {
        withdrawalDayIndex,
        withdrawalDay: nextDay,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return this.getWithdrawalSchedule();
  }

  async create(
    actor: AuthenticatedUser,
    dto: CreateWithdrawalDto,
    meta: RequestMeta,
    now: Date = new Date(),
  ) {
    const schedule = await this.getWithdrawalSchedule();
    if (!isWithdrawalDayMatching(schedule.withdrawalDayIndex, now)) {
      throw new BadRequestException(
        `Commission withdrawals are only allowed on ${schedule.withdrawalDay}s`,
      );
    }

    const trimmedPaymentMethod = dto.paymentMethod.trim();
    const trimmedAccountDetails = dto.accountDetails.trim();
    if (!trimmedPaymentMethod) {
      throw new BadRequestException('Payment method cannot be empty');
    }
    if (!trimmedAccountDetails) {
      throw new BadRequestException('Account details cannot be empty');
    }

    if (dto.idempotencyKey) {
      const existing = await this.withdrawalRepo.findOne({
        where: { idempotencyKey: dto.idempotencyKey },
      });
      if (existing) {
        if (existing.agentId !== actor.id) {
          throw new ConflictException('Idempotency key is already in use');
        }
        return existing;
      }
    }

    await assertSecurityDepositApproved(this.dataSource, actor.id);

    const requestAmount = toDecimal(dto.amount);
    const commissionModel = dto.commissionModel ?? CommissionModelType.FIXED;

    let saved: Withdrawal;
    try {
      saved = await this.dataSource.transaction(async (manager) => {
        const userRepo = manager.getRepository(User);
        if (typeof userRepo?.createQueryBuilder === 'function') {
          await userRepo
            .createQueryBuilder('u')
            .setLock('pessimistic_write')
            .where('u.id = :id', { id: actor.id })
            .getOne();
        }
        const ledgerRepo = manager.getRepository(CommissionLedger);
        const wdRepo = manager.getRepository(Withdrawal);

        const latestLedger = await ledgerRepo
          .createQueryBuilder('cl')
          .setLock('pessimistic_write')
          .where('cl.agentId = :agentId', { agentId: actor.id })
          .andWhere('cl.commissionModel = :model', { model: commissionModel })
          .orderBy('cl.id', 'DESC')
          .getOne();

        const availableBalance = latestLedger
          ? toDecimal(latestLedger.balanceAfter)
          : new Decimal(0);

        if (requestAmount.gt(availableBalance)) {
          throw new BadRequestException(
            `Insufficient available ${commissionModel} commission balance (${formatMoney(availableBalance)})`,
          );
        }

        const withdrawal = await wdRepo.save(
          wdRepo.create({
            agentId: actor.id,
            commissionModel,
            amount: formatMoney(requestAmount),
            paymentMethod: trimmedPaymentMethod,
            accountDetails: trimmedAccountDetails,
            idempotencyKey: dto.idempotencyKey ?? null,
            requestDate: now,
            status: WithdrawalStatus.PENDING,
          }),
        );

        const nextBalance = availableBalance.minus(requestAmount);

        await ledgerRepo.save(
          ledgerRepo.create({
            agentId: actor.id,
            commissionModel,
            entryType: LedgerEntryType.WITHDRAWAL_HOLD,
            amount: formatMoney(requestAmount.negated()),
            balanceAfter: formatMoney(nextBalance),
            referenceType: 'WITHDRAWAL',
            referenceId: withdrawal.id,
            description: `Reserved ${formatMoney(requestAmount)} (${commissionModel}) for withdrawal request #${withdrawal.id}`,
          }),
        );

        return withdrawal;
      });
    } catch (error) {
      const code =
        (error as { code?: string; driverError?: { code?: string } })?.code ??
        (error as { driverError?: { code?: string } })?.driverError?.code;
      if (code === '23505' && dto.idempotencyKey) {
        const existing = await this.withdrawalRepo.findOne({
          where: { idempotencyKey: dto.idempotencyKey },
        });
        if (existing) {
          if (existing.agentId !== actor.id) {
            throw new ConflictException('Idempotency key is already in use');
          }
          return existing;
        }
      }
      throw error;
    }

    await this.auditLogsService.record({
      actorUserId: actor.id,
      targetUserId: actor.id,
      action: 'WITHDRAWAL_REQUESTED',
      module: 'withdrawals',
      description: `Submitted withdrawal request #${saved.id} for ${saved.amount}`,
      newValues: {
        id: saved.id,
        amount: saved.amount,
        paymentMethod: saved.paymentMethod,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return saved;
  }

  async findMyWithdrawals(
    agentId: number,
    options?: { page?: number; limit?: number; status?: WithdrawalStatus },
  ) {
    const page = Math.max(1, options?.page ?? 1);
    const limit = Math.min(100, Math.max(1, options?.limit ?? 20));

    const qb = this.withdrawalRepo
      .createQueryBuilder('wd')
      .where('wd.agentId = :agentId', { agentId })
      .orderBy('wd.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    if (options?.status) {
      qb.andWhere('wd.status = :status', { status: options.status });
    }

    const [items, total] = await qb.getManyAndCount();
    return {
      items,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async findAllAdmin(options?: {
    page?: number;
    limit?: number;
    status?: WithdrawalStatus;
  }) {
    const page = Math.max(1, options?.page ?? 1);
    const limit = Math.min(100, Math.max(1, options?.limit ?? 20));

    const qb = this.withdrawalRepo
      .createQueryBuilder('wd')
      .leftJoin('wd.agent', 'agent')
      .addSelect(['agent.id', 'agent.fullName', 'agent.email'])
      .orderBy('wd.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    if (options?.status) {
      qb.andWhere('wd.status = :status', { status: options.status });
    }

    const [items, total] = await qb.getManyAndCount();
    return {
      items,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async approve(
    actor: AuthenticatedUser,
    withdrawalId: number,
    remarks: string | undefined,
    meta: RequestMeta,
    screenshot?: TransactionMessageFile,
  ) {
    if (screenshot && !isValidTransactionMessageImage(screenshot)) {
      throw new BadRequestException(
        'Payout screenshot must be a valid PNG, JPG, or WEBP image.',
      );
    }

    const approved = await this.dataSource.transaction(async (manager) => {
      const wdRepo = manager.getRepository(Withdrawal);
      const wd = await wdRepo
        .createQueryBuilder('wd')
        .setLock('pessimistic_write')
        .where('wd.id = :id', { id: withdrawalId })
        .getOne();

      if (!wd) {
        throw new NotFoundException('Withdrawal request not found');
      }
      if (wd.status !== WithdrawalStatus.PENDING) {
        throw new BadRequestException(
          `Cannot approve withdrawal in ${wd.status} status`,
        );
      }

      wd.status = WithdrawalStatus.COMPLETED;
      wd.adminId = actor.id;
      wd.processedDate = new Date();
      wd.adminRemarks = remarks?.trim() || null;

      if (screenshot) {
        wd.adminScreenshotData = screenshot.buffer;
        wd.adminScreenshotMimeType = screenshot.mimetype;
        wd.adminScreenshotFileName = basename(screenshot.originalname)
          .replace(/[^\w.-]/g, '_')
          .slice(0, 255);
      }

      const saved = await wdRepo.save(wd);
      saved.adminScreenshotData = null;
      return saved;
    });

    await this.auditLogsService.record({
      actorUserId: actor.id,
      targetUserId: approved.agentId,
      action: 'WITHDRAWAL_APPROVED',
      module: 'withdrawals',
      description: `Approved withdrawal #${approved.id} for ${approved.amount}`,
      newValues: {
        id: approved.id,
        status: approved.status,
        hasScreenshot: Boolean(approved.adminScreenshotMimeType),
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return approved;
  }

  async getAdminScreenshot(actor: AuthenticatedUser, withdrawalId: number) {
    const wd = await this.withdrawalRepo
      .createQueryBuilder('wd')
      .addSelect('wd.adminScreenshotData')
      .where('wd.id = :id', { id: withdrawalId })
      .getOne();

    if (!wd) {
      throw new NotFoundException('Withdrawal request not found');
    }

    if (
      (actor.roleName === RoleName.AGENT || actor.roleName === RoleName.STAR) &&
      wd.agentId !== actor.id
    ) {
      throw new ForbiddenException('Access denied');
    }

    if (!wd.adminScreenshotData || !wd.adminScreenshotMimeType) {
      throw new NotFoundException('Payout screenshot not found');
    }

    return {
      buffer: wd.adminScreenshotData,
      mimeType: wd.adminScreenshotMimeType,
      fileName:
        wd.adminScreenshotFileName || `withdrawal-${wd.id}-screenshot.png`,
    };
  }

  async reject(
    actor: AuthenticatedUser,
    withdrawalId: number,
    remarks: string | undefined,
    meta: RequestMeta,
  ) {
    const rejected = await this.dataSource.transaction(async (manager) => {
      const wdRepo = manager.getRepository(Withdrawal);
      const ledgerRepo = manager.getRepository(CommissionLedger);

      const wd = await wdRepo
        .createQueryBuilder('wd')
        .setLock('pessimistic_write')
        .where('wd.id = :id', { id: withdrawalId })
        .getOne();

      if (!wd) {
        throw new NotFoundException('Withdrawal request not found');
      }
      if (wd.status !== WithdrawalStatus.PENDING) {
        throw new BadRequestException(
          `Cannot reject withdrawal in ${wd.status} status`,
        );
      }

      wd.status = WithdrawalStatus.REJECTED;
      wd.adminId = actor.id;
      wd.processedDate = new Date();
      wd.adminRemarks = remarks?.trim() ?? 'Rejected by admin';
      const savedWd = await wdRepo.save(wd);

      // Lock agent row before reading/appending CommissionLedger, then release reserved hold
      const userRepo = manager.getRepository(User);
      if (typeof userRepo?.createQueryBuilder === 'function') {
        await userRepo
          .createQueryBuilder('u')
          .setLock('pessimistic_write')
          .where('u.id = :id', { id: wd.agentId })
          .getOne();
      }
      const latestLedger = await ledgerRepo
        .createQueryBuilder('cl')
        .setLock('pessimistic_write')
        .where('cl.agentId = :agentId', { agentId: wd.agentId })
        .andWhere('cl.commissionModel = :model', { model: wd.commissionModel })
        .orderBy('cl.id', 'DESC')
        .getOne();

      const currentBalance = latestLedger
        ? toDecimal(latestLedger.balanceAfter)
        : new Decimal(0);
      const releaseAmount = toDecimal(wd.amount);
      const nextBalance = currentBalance.plus(releaseAmount);

      await ledgerRepo.save(
        ledgerRepo.create({
          agentId: wd.agentId,
          commissionModel: wd.commissionModel,
          entryType: LedgerEntryType.WITHDRAWAL_RELEASE,
          amount: formatMoney(releaseAmount),
          balanceAfter: formatMoney(nextBalance),
          referenceType: 'WITHDRAWAL',
          referenceId: wd.id,
          description: `Released ${formatMoney(releaseAmount)} (${wd.commissionModel}) from rejected withdrawal #${wd.id}`,
        }),
      );

      return savedWd;
    });

    await this.auditLogsService.record({
      actorUserId: actor.id,
      targetUserId: rejected.agentId,
      action: 'WITHDRAWAL_REJECTED',
      module: 'withdrawals',
      description: `Rejected withdrawal #${rejected.id}: ${rejected.adminRemarks}`,
      newValues: { id: rejected.id, status: rejected.status },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return rejected;
  }
}
