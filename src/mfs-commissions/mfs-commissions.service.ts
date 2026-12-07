import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Decimal } from 'decimal.js';
import { DataSource, IsNull, Repository } from 'typeorm';
import { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import { CommissionLedger } from '../commissions/entities/commission-ledger.entity.js';
import {
  CommissionModelType,
  CommissionStatus,
  LedgerEntryType,
  MfsChannelCode,
  MfsLimitMode,
  MfsLimitResetPolicy,
  MfsTransactionStatus,
  MfsTransactionType,
  MfsVerificationStatus,
  WithdrawalStatus,
} from '../common/enums/investment.enum.js';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface.js';
import {
  calculateDailyCommission,
  formatMoney,
  toDecimal,
} from '../common/utils/decimal.util.js';
import type { RequestMeta } from '../permissions/permissions.service.js';
import { User } from '../users/entities/user.entity.js';
import { Withdrawal } from '../withdrawals/entities/withdrawal.entity.js';
import type {
  CreateMfsTransactionDto,
  UpdateMfsTransactionStatusDto,
  UpdatePaymentChannelDto,
  UpsertMfsCommissionSettingDto,
  VerifyMfsTransactionDto,
} from './dto/mfs-commission.dto.js';
import { MfsCommissionSetting } from './entities/mfs-commission-setting.entity.js';
import { MfsTransaction } from './entities/mfs-transaction.entity.js';
import { PaymentChannel } from './entities/payment-channel.entity.js';
import { TransactionCommission } from './entities/transaction-commission.entity.js';
import { TransactionVerification } from './entities/transaction-verification.entity.js';

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

function getDhakaDateString(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

function getDhakaDayStart(now: Date = new Date()): Date {
  const dateStr = getDhakaDateString(now);
  return new Date(`${dateStr}T00:00:00.000+06:00`);
}

function getWindowStart(
  policy: MfsLimitResetPolicy,
  now: Date = new Date(),
): Date {
  if (policy === MfsLimitResetPolicy.ROLLING_24H) {
    return new Date(now.getTime() - TWENTY_FOUR_HOURS_MS);
  }
  return getDhakaDayStart(now);
}

@Injectable()
export class MfsCommissionsService {
  constructor(
    @InjectRepository(PaymentChannel)
    private readonly channelRepo: Repository<PaymentChannel>,
    @InjectRepository(MfsCommissionSetting)
    private readonly settingRepo: Repository<MfsCommissionSetting>,
    @InjectRepository(MfsTransaction)
    private readonly txRepo: Repository<MfsTransaction>,
    @InjectRepository(TransactionVerification)
    private readonly verificationRepo: Repository<TransactionVerification>,
    @InjectRepository(TransactionCommission)
    private readonly txCommRepo: Repository<TransactionCommission>,
    @InjectRepository(CommissionLedger)
    private readonly ledgerRepo: Repository<CommissionLedger>,
    @InjectRepository(Withdrawal)
    private readonly withdrawalRepo: Repository<Withdrawal>,
    private readonly dataSource: DataSource,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  async listPaymentChannels(onlyActive = false) {
    return this.channelRepo.find({
      where: onlyActive ? { isActive: true } : {},
      order: { id: 'ASC' },
    });
  }

  async updatePaymentChannel(
    actor: AuthenticatedUser,
    id: number,
    dto: UpdatePaymentChannelDto,
    meta: RequestMeta,
  ) {
    const channel = await this.channelRepo.findOne({ where: { id } });
    if (!channel) {
      throw new NotFoundException('Payment channel not found');
    }

    if (dto.name !== undefined) channel.name = dto.name.trim();
    if (dto.merchantAccountNumber !== undefined) {
      channel.merchantAccountNumber = dto.merchantAccountNumber?.trim() || null;
    }
    if (dto.verificationMode !== undefined) {
      channel.verificationMode = dto.verificationMode.trim();
    }
    if (dto.isActive !== undefined) channel.isActive = dto.isActive;

    const saved = await this.channelRepo.save(channel);

    await this.auditLogsService.record({
      actorUserId: actor.id,
      action: 'PAYMENT_CHANNEL_UPDATED',
      module: 'mfs_commissions',
      description: `Updated MFS channel ${saved.code} (${saved.name})`,
      newValues: {
        id: saved.id,
        isActive: saved.isActive,
        merchantAccountNumber: saved.merchantAccountNumber,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return saved;
  }

  async resolveEffectiveSetting(agentId: number): Promise<MfsCommissionSetting> {
    const individual = await this.settingRepo.findOne({
      where: { agentId },
    });
    if (individual) {
      return individual;
    }

    const globalDefault = await this.settingRepo.findOne({
      where: { agentId: IsNull() },
    });
    if (!globalDefault) {
      throw new NotFoundException(
        'MFS commission configuration not found. Please configure global default settings.',
      );
    }
    return globalDefault;
  }

  async listSettings() {
    return this.settingRepo
      .createQueryBuilder('s')
      .leftJoin('s.agent', 'agent')
      .addSelect(['agent.id', 'agent.fullName', 'agent.email'])
      .orderBy('s.agentId', 'ASC', 'NULLS FIRST')
      .getMany();
  }

  async upsertSetting(
    actor: AuthenticatedUser,
    dto: UpsertMfsCommissionSettingDto,
    meta: RequestMeta,
  ) {
    const targetAgentId = dto.agentId ?? null;
    if (dto.minTransactionAmount > dto.maxTransactionAmount) {
      throw new BadRequestException(
        'minTransactionAmount cannot exceed maxTransactionAmount',
      );
    }

    let setting = await this.settingRepo.findOne({
      where: targetAgentId === null ? { agentId: IsNull() } : { agentId: targetAgentId },
    });

    if (!setting) {
      setting = this.settingRepo.create({
        agentId: targetAgentId,
      });
    }

    setting.cashInRate = formatMoney(dto.cashInRate);
    setting.cashOutRate = formatMoney(dto.cashOutRate);
    setting.minTransactionAmount = formatMoney(dto.minTransactionAmount);
    setting.maxTransactionAmount = formatMoney(dto.maxTransactionAmount);
    setting.dailyCombinedLimit = formatMoney(dto.dailyCombinedLimit);
    setting.dailyCashInLimit =
      dto.dailyCashInLimit !== undefined && dto.dailyCashInLimit !== null
        ? formatMoney(dto.dailyCashInLimit)
        : null;
    setting.dailyCashOutLimit =
      dto.dailyCashOutLimit !== undefined && dto.dailyCashOutLimit !== null
        ? formatMoney(dto.dailyCashOutLimit)
        : null;
    setting.limitMode = dto.limitMode ?? MfsLimitMode.COMBINED;
    setting.resetPolicy = dto.resetPolicy ?? MfsLimitResetPolicy.CALENDAR_DAY;
    setting.isActive = dto.isActive ?? true;
    setting.setById = actor.id;
    setting.notes = dto.notes?.trim() ?? null;

    const saved = await this.settingRepo.save(setting);

    await this.auditLogsService.record({
      actorUserId: actor.id,
      targetUserId: targetAgentId,
      action: 'MFS_COMMISSION_SETTING_SAVED',
      module: 'mfs_commissions',
      description: targetAgentId
        ? `Updated MFS commission settings for agent #${targetAgentId}`
        : 'Updated global default MFS commission settings',
      newValues: {
        cashInRate: saved.cashInRate,
        cashOutRate: saved.cashOutRate,
        limitMode: saved.limitMode,
        resetPolicy: saved.resetPolicy,
        dailyCombinedLimit: saved.dailyCombinedLimit,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return saved;
  }

  async getAgentDailyLimitStatus(agentId: number, now: Date = new Date()) {
    const setting = await this.resolveEffectiveSetting(agentId);
    const windowStart = getWindowStart(setting.resetPolicy, now);

    const activeStatuses = [
      MfsTransactionStatus.PENDING,
      MfsTransactionStatus.PROCESSING,
      MfsTransactionStatus.COMPLETED,
    ];

    const recent = await this.txRepo
      .createQueryBuilder('tx')
      .where('tx.agentId = :agentId', { agentId })
      .andWhere('tx.status IN (:...statuses)', { statuses: activeStatuses })
      .andWhere('tx.transactionDate >= :windowStart', { windowStart })
      .getMany();

    const cashInUsed = recent
      .filter((t) => t.transactionType === MfsTransactionType.CASH_IN)
      .reduce((sum, t) => sum.plus(toDecimal(t.amount)), new Decimal(0));

    const cashOutUsed = recent
      .filter((t) => t.transactionType === MfsTransactionType.CASH_OUT)
      .reduce((sum, t) => sum.plus(toDecimal(t.amount)), new Decimal(0));

    const totalUsed = cashInUsed.plus(cashOutUsed);
    const combinedLimit = toDecimal(setting.dailyCombinedLimit);
    const cashInLimit = setting.dailyCashInLimit
      ? toDecimal(setting.dailyCashInLimit)
      : combinedLimit;
    const cashOutLimit = setting.dailyCashOutLimit
      ? toDecimal(setting.dailyCashOutLimit)
      : combinedLimit;

    return {
      limitMode: setting.limitMode,
      resetPolicy: setting.resetPolicy,
      windowStart: windowStart.toISOString(),
      cashInRate: setting.cashInRate,
      cashOutRate: setting.cashOutRate,
      minTransactionAmount: setting.minTransactionAmount,
      maxTransactionAmount: setting.maxTransactionAmount,
      dailyCombinedLimit: formatMoney(combinedLimit),
      dailyCashInLimit: formatMoney(cashInLimit),
      dailyCashOutLimit: formatMoney(cashOutLimit),
      cashInUsed: formatMoney(cashInUsed),
      cashOutUsed: formatMoney(cashOutUsed),
      totalUsed: formatMoney(totalUsed),
      remainingCombined: formatMoney(
        Decimal.max(new Decimal(0), combinedLimit.minus(totalUsed)),
      ),
      remainingCashIn: formatMoney(
        Decimal.max(new Decimal(0), cashInLimit.minus(cashInUsed)),
      ),
      remainingCashOut: formatMoney(
        Decimal.max(new Decimal(0), cashOutLimit.minus(cashOutUsed)),
      ),
      isActive: setting.isActive,
    };
  }

  async createAgentTransaction(
    actor: AuthenticatedUser,
    dto: CreateMfsTransactionDto,
    meta: RequestMeta,
    now: Date = new Date(),
  ) {
    if (dto.idempotencyKey) {
      const existingByIdem = await this.txRepo.findOne({
        where: { idempotencyKey: dto.idempotencyKey },
      });
      if (existingByIdem) {
        return existingByIdem;
      }
    }

    const extRef = dto.externalReferenceId.trim();
    const existingRef = await this.txRepo.findOne({
      where: { externalReferenceId: extRef },
    });
    if (existingRef) {
      throw new ConflictException(
        'Duplicate external transaction reference ID',
      );
    }

    const channel = await this.channelRepo.findOne({
      where: { code: dto.channelCode, isActive: true },
    });
    if (!channel) {
      throw new BadRequestException(
        `Payment channel ${dto.channelCode} is not active or supported`,
      );
    }

    const requestAmount = toDecimal(dto.amount);

    const saved = await this.dataSource.transaction(async (manager) => {
      // Lock agent's user row to enforce atomic concurrent daily limit checks
      await manager
        .getRepository(User)
        .createQueryBuilder('u')
        .setLock('pessimistic_write')
        .where('u.id = :id', { id: actor.id })
        .getOne();

      const settingRepo = manager.getRepository(MfsCommissionSetting);
      const setting =
        (await settingRepo.findOne({ where: { agentId: actor.id } })) ??
        (await settingRepo.findOne({ where: { agentId: IsNull() } }));

      if (!setting || !setting.isActive) {
        throw new BadRequestException(
          'MFS transaction commission profile is currently inactive for your account',
        );
      }

      const minAmt = toDecimal(setting.minTransactionAmount);
      const maxAmt = toDecimal(setting.maxTransactionAmount);
      if (requestAmount.lt(minAmt) || requestAmount.gt(maxAmt)) {
        throw new BadRequestException(
          `Transaction amount must be between ৳${formatMoney(minAmt)} and ৳${formatMoney(maxAmt)}`,
        );
      }

      const windowStart = getWindowStart(setting.resetPolicy, now);
      const activeStatuses = [
        MfsTransactionStatus.PENDING,
        MfsTransactionStatus.PROCESSING,
        MfsTransactionStatus.COMPLETED,
      ];

      const recent = await manager
        .getRepository(MfsTransaction)
        .createQueryBuilder('tx')
        .where('tx.agentId = :agentId', { agentId: actor.id })
        .andWhere('tx.status IN (:...statuses)', { statuses: activeStatuses })
        .andWhere('tx.transactionDate >= :windowStart', { windowStart })
        .getMany();

      if (setting.limitMode === MfsLimitMode.SEPARATE) {
        const usedForType = recent
          .filter((t) => t.transactionType === dto.transactionType)
          .reduce((sum, t) => sum.plus(toDecimal(t.amount)), new Decimal(0));
        const typeLimit = toDecimal(
          dto.transactionType === MfsTransactionType.CASH_IN
            ? (setting.dailyCashInLimit ?? setting.dailyCombinedLimit)
            : (setting.dailyCashOutLimit ?? setting.dailyCombinedLimit),
        );
        if (usedForType.plus(requestAmount).gt(typeLimit)) {
          const remaining = Decimal.max(
            new Decimal(0),
            typeLimit.minus(usedForType),
          );
          throw new BadRequestException(
            `Daily ${dto.transactionType} limit exceeded. Remaining: ৳${formatMoney(remaining)}`,
          );
        }
      } else {
        const totalUsed = recent.reduce(
          (sum, t) => sum.plus(toDecimal(t.amount)),
          new Decimal(0),
        );
        const combinedLimit = toDecimal(setting.dailyCombinedLimit);
        if (totalUsed.plus(requestAmount).gt(combinedLimit)) {
          const remaining = Decimal.max(
            new Decimal(0),
            combinedLimit.minus(totalUsed),
          );
          throw new BadRequestException(
            `Daily combined transaction limit exceeded. Remaining: ৳${formatMoney(remaining)}`,
          );
        }
      }

      const rate =
        dto.transactionType === MfsTransactionType.CASH_IN
          ? setting.cashInRate
          : setting.cashOutRate;

      const estimatedCommission = calculateDailyCommission(requestAmount, rate);
      const txCode = `MFS-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;

      const txRepo = manager.getRepository(MfsTransaction);
      return txRepo.save(
        txRepo.create({
          transactionCode: txCode,
          agentId: actor.id,
          paymentChannelId: channel.id,
          channelCode: channel.code,
          transactionType: dto.transactionType,
          amount: formatMoney(requestAmount),
          externalReferenceId: extRef,
          customerReference: dto.customerReference?.trim() ?? null,
          transactionDate: now,
          verificationStatus: MfsVerificationStatus.UNVERIFIED,
          status: MfsTransactionStatus.PENDING,
          commissionRate: formatMoney(rate),
          commissionAmount: estimatedCommission,
          commissionGenerated: false,
          notes: dto.notes?.trim() ?? null,
          idempotencyKey: dto.idempotencyKey ?? null,
        }),
      );
    });

    await this.auditLogsService.record({
      actorUserId: actor.id,
      targetUserId: actor.id,
      action: 'MFS_TRANSACTION_SUBMITTED',
      module: 'mfs_commissions',
      description: `Submitted ${saved.channelCode} ${saved.transactionType} transaction ${saved.transactionCode} for ৳${saved.amount}`,
      newValues: {
        id: saved.id,
        transactionCode: saved.transactionCode,
        amount: saved.amount,
        externalReferenceId: saved.externalReferenceId,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return saved;
  }

  async verifyAndCompleteTransaction(
    actor: AuthenticatedUser,
    transactionId: number,
    dto: VerifyMfsTransactionDto,
    meta: RequestMeta,
  ) {
    const result = await this.dataSource.transaction(async (manager) => {
      const txRepo = manager.getRepository(MfsTransaction);
      const tx = await txRepo
        .createQueryBuilder('tx')
        .setLock('pessimistic_write')
        .where('tx.id = :id', { id: transactionId })
        .getOne();

      if (!tx) {
        throw new NotFoundException('MFS transaction not found');
      }

      if (
        tx.status === MfsTransactionStatus.COMPLETED &&
        tx.commissionGenerated
      ) {
        return tx;
      }

      if (
        tx.status === MfsTransactionStatus.FAILED ||
        tx.status === MfsTransactionStatus.REJECTED ||
        tx.status === MfsTransactionStatus.REVERSED ||
        tx.status === MfsTransactionStatus.REFUNDED
      ) {
        throw new BadRequestException(
          `Cannot verify transaction in ${tx.status} status`,
        );
      }

      const settingRepo = manager.getRepository(MfsCommissionSetting);
      const setting =
        (await settingRepo.findOne({ where: { agentId: tx.agentId } })) ??
        (await settingRepo.findOne({ where: { agentId: IsNull() } }));

      const rate =
        tx.transactionType === MfsTransactionType.CASH_IN
          ? (setting?.cashInRate ?? tx.commissionRate)
          : (setting?.cashOutRate ?? tx.commissionRate);

      // Always calculate commission on backend from verified transaction amount
      const commissionAmount = calculateDailyCommission(tx.amount, rate);
      const commissionDate = getDhakaDateString(tx.transactionDate);

      tx.verificationStatus = MfsVerificationStatus.VERIFIED;
      tx.status = MfsTransactionStatus.COMPLETED;
      tx.commissionRate = formatMoney(rate);
      tx.commissionAmount = commissionAmount;
      tx.commissionGenerated = true;
      tx.verifiedById = actor.id;
      tx.verifiedAt = new Date();
      const savedTx = await txRepo.save(tx);

      const verRepo = manager.getRepository(TransactionVerification);
      await verRepo.save(
        verRepo.create({
          mfsTransactionId: savedTx.id,
          verificationMethod: dto.verificationMethod?.trim() || 'RECONCILIATION',
          providerReference:
            dto.providerReference?.trim() || savedTx.externalReferenceId,
          verificationStatus: MfsVerificationStatus.VERIFIED,
          verifiedById: actor.id,
          remarks: dto.remarks?.trim() ?? null,
        }),
      );

      const commRepo = manager.getRepository(TransactionCommission);
      const existingComm = await commRepo.findOne({
        where: { mfsTransactionId: savedTx.id },
      });

      if (!existingComm) {
        const savedComm = await commRepo.save(
          commRepo.create({
            agentId: savedTx.agentId,
            mfsTransactionId: savedTx.id,
            transactionType: savedTx.transactionType,
            channelCode: savedTx.channelCode,
            transactionAmount: savedTx.amount,
            commissionRate: savedTx.commissionRate,
            commissionAmount,
            commissionDate,
            status: CommissionStatus.AVAILABLE,
          }),
        );

        const ledgerRepo = manager.getRepository(CommissionLedger);
        const latestLedger = await ledgerRepo
          .createQueryBuilder('cl')
          .setLock('pessimistic_write')
          .where('cl.agentId = :agentId', { agentId: savedTx.agentId })
          .andWhere('cl.commissionModel = :model', {
            model: CommissionModelType.TRANSACTION,
          })
          .orderBy('cl.id', 'DESC')
          .getOne();

        const currentBalance = latestLedger
          ? toDecimal(latestLedger.balanceAfter)
          : new Decimal(0);
        const nextBalance = currentBalance.plus(toDecimal(commissionAmount));

        await ledgerRepo.save(
          ledgerRepo.create({
            agentId: savedTx.agentId,
            commissionModel: CommissionModelType.TRANSACTION,
            entryType: LedgerEntryType.COMMISSION_CREDIT,
            amount: formatMoney(commissionAmount),
            balanceAfter: formatMoney(nextBalance),
            referenceType: 'TRANSACTION_COMMISSION',
            referenceId: savedComm.id,
            description: `${savedTx.channelCode} ${savedTx.transactionType} commission (${savedTx.commissionRate}%) for ${savedTx.transactionCode}`,
          }),
        );
      }

      return savedTx;
    });

    await this.auditLogsService.record({
      actorUserId: actor.id,
      targetUserId: result.agentId,
      action: 'MFS_TRANSACTION_VERIFIED',
      module: 'mfs_commissions',
      description: `Verified & completed ${result.transactionCode}, generated ৳${result.commissionAmount} commission`,
      newValues: {
        id: result.id,
        status: result.status,
        commissionAmount: result.commissionAmount,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return result;
  }

  async updateTransactionStatus(
    actor: AuthenticatedUser,
    transactionId: number,
    dto: UpdateMfsTransactionStatusDto,
    meta: RequestMeta,
  ) {
    const updated = await this.dataSource.transaction(async (manager) => {
      const txRepo = manager.getRepository(MfsTransaction);
      const tx = await txRepo
        .createQueryBuilder('tx')
        .setLock('pessimistic_write')
        .where('tx.id = :id', { id: transactionId })
        .getOne();

      if (!tx) {
        throw new NotFoundException('MFS transaction not found');
      }

      if (dto.status === MfsTransactionStatus.COMPLETED) {
        throw new BadRequestException(
          'Use the /verify endpoint to mark a transaction COMPLETED and generate commission',
        );
      }

      const wasCommissionGenerated = tx.commissionGenerated;
      tx.status = dto.status;

      if (
        dto.status === MfsTransactionStatus.REVERSED ||
        dto.status === MfsTransactionStatus.REFUNDED
      ) {
        tx.verificationStatus = MfsVerificationStatus.REVERSED;
      } else if (
        dto.status === MfsTransactionStatus.FAILED ||
        dto.status === MfsTransactionStatus.REJECTED
      ) {
        tx.verificationStatus = MfsVerificationStatus.FAILED;
      }

      if (dto.remarks) {
        tx.notes = dto.remarks.trim();
      }

      const savedTx = await txRepo.save(tx);

      if (wasCommissionGenerated) {
        const commRepo = manager.getRepository(TransactionCommission);
        const existingComm = await commRepo.findOne({
          where: { mfsTransactionId: savedTx.id },
        });
        if (
          existingComm &&
          existingComm.status !== CommissionStatus.REVERSED
        ) {
          existingComm.status = CommissionStatus.REVERSED;
          await commRepo.save(existingComm);

          const ledgerRepo = manager.getRepository(CommissionLedger);
          const latestLedger = await ledgerRepo
            .createQueryBuilder('cl')
            .setLock('pessimistic_write')
            .where('cl.agentId = :agentId', { agentId: savedTx.agentId })
            .andWhere('cl.commissionModel = :model', {
              model: CommissionModelType.TRANSACTION,
            })
            .orderBy('cl.id', 'DESC')
            .getOne();

          const currentBalance = latestLedger
            ? toDecimal(latestLedger.balanceAfter)
            : new Decimal(0);
          const reversalAmt = toDecimal(existingComm.commissionAmount);
          const nextBalance = currentBalance.minus(reversalAmt);

          await ledgerRepo.save(
            ledgerRepo.create({
              agentId: savedTx.agentId,
              commissionModel: CommissionModelType.TRANSACTION,
              entryType: LedgerEntryType.REVERSAL_DEBIT,
              amount: formatMoney(reversalAmt.negated()),
              balanceAfter: formatMoney(nextBalance),
              referenceType: 'TRANSACTION_COMMISSION_REVERSAL',
              referenceId: existingComm.id,
              description: `Reversed ৳${formatMoney(reversalAmt)} commission due to ${dto.status} on ${savedTx.transactionCode}`,
            }),
          );
        }
      }

      return savedTx;
    });

    await this.auditLogsService.record({
      actorUserId: actor.id,
      targetUserId: updated.agentId,
      action: 'MFS_TRANSACTION_STATUS_UPDATED',
      module: 'mfs_commissions',
      description: `Updated ${updated.transactionCode} status to ${updated.status}`,
      newValues: { id: updated.id, status: updated.status },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return updated;
  }

  async getAgentDashboardSummary(agentId: number, now: Date = new Date()) {
    const todayStr = getDhakaDateString(now);
    const monthPrefix = todayStr.slice(0, 7);

    const [limitStatus, commissions, transactions, latestLedger, withdrawals] =
      await Promise.all([
        this.getAgentDailyLimitStatus(agentId, now),
        this.txCommRepo.find({ where: { agentId } }),
        this.txRepo.find({ where: { agentId } }),
        this.ledgerRepo.findOne({
          where: {
            agentId,
            commissionModel: CommissionModelType.TRANSACTION,
          },
          order: { id: 'DESC' },
        }),
        this.withdrawalRepo.find({
          where: {
            agentId,
            commissionModel: CommissionModelType.TRANSACTION,
          },
        }),
      ]);

    const todayCompletedTx = transactions.filter(
      (t) =>
        t.status === MfsTransactionStatus.COMPLETED &&
        getDhakaDateString(t.transactionDate) === todayStr,
    );

    const todaysCashIn = todayCompletedTx
      .filter((t) => t.transactionType === MfsTransactionType.CASH_IN)
      .reduce((sum, t) => sum.plus(toDecimal(t.amount)), new Decimal(0));

    const todaysCashOut = todayCompletedTx
      .filter((t) => t.transactionType === MfsTransactionType.CASH_OUT)
      .reduce((sum, t) => sum.plus(toDecimal(t.amount)), new Decimal(0));

    const activeCommissions = commissions.filter(
      (c) => c.status !== CommissionStatus.REVERSED,
    );

    const todaysCashInCommission = activeCommissions
      .filter(
        (c) =>
          c.commissionDate === todayStr &&
          c.transactionType === MfsTransactionType.CASH_IN,
      )
      .reduce((sum, c) => sum.plus(toDecimal(c.commissionAmount)), new Decimal(0));

    const todaysCashOutCommission = activeCommissions
      .filter(
        (c) =>
          c.commissionDate === todayStr &&
          c.transactionType === MfsTransactionType.CASH_OUT,
      )
      .reduce((sum, c) => sum.plus(toDecimal(c.commissionAmount)), new Decimal(0));

    const monthlyCommission = activeCommissions
      .filter((c) => c.commissionDate.startsWith(monthPrefix))
      .reduce((sum, c) => sum.plus(toDecimal(c.commissionAmount)), new Decimal(0));

    const pendingCommission = transactions
      .filter(
        (t) =>
          t.status === MfsTransactionStatus.PENDING ||
          t.status === MfsTransactionStatus.PROCESSING,
      )
      .reduce((sum, t) => sum.plus(toDecimal(t.commissionAmount)), new Decimal(0));

    const withdrawnCommission = withdrawals
      .filter(
        (w) =>
          w.status === WithdrawalStatus.APPROVED ||
          w.status === WithdrawalStatus.COMPLETED,
      )
      .reduce((sum, w) => sum.plus(toDecimal(w.amount)), new Decimal(0));

    const availableCommissionBalance = latestLedger
      ? toDecimal(latestLedger.balanceAfter)
      : new Decimal(0);

    return {
      todaysCashIn: formatMoney(todaysCashIn),
      todaysCashOut: formatMoney(todaysCashOut),
      totalDailyVolume: formatMoney(todaysCashIn.plus(todaysCashOut)),
      todaysCashInCommission: formatMoney(todaysCashInCommission),
      todaysCashOutCommission: formatMoney(todaysCashOutCommission),
      todaysTotalCommission: formatMoney(
        todaysCashInCommission.plus(todaysCashOutCommission),
      ),
      monthlyCommission: formatMoney(monthlyCommission),
      availableCommissionBalance: formatMoney(availableCommissionBalance),
      pendingCommission: formatMoney(pendingCommission),
      withdrawnCommission: formatMoney(withdrawnCommission),
      limitStatus,
    };
  }

  async listTransactions(options: {
    agentId?: number;
    channelCode?: MfsChannelCode;
    transactionType?: MfsTransactionType;
    status?: MfsTransactionStatus;
    dateFrom?: string;
    dateTo?: string;
    page?: number;
    limit?: number;
  }) {
    const page = Math.max(1, options.page ?? 1);
    const limit = Math.min(100, Math.max(1, options.limit ?? 20));

    const qb = this.txRepo
      .createQueryBuilder('tx')
      .leftJoin('tx.agent', 'agent')
      .addSelect(['agent.id', 'agent.fullName', 'agent.email'])
      .leftJoinAndSelect('tx.paymentChannel', 'channel')
      .orderBy('tx.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    if (options.agentId) {
      qb.andWhere('tx.agentId = :agentId', { agentId: options.agentId });
    }
    if (options.channelCode) {
      qb.andWhere('tx.channelCode = :channelCode', {
        channelCode: options.channelCode,
      });
    }
    if (options.transactionType) {
      qb.andWhere('tx.transactionType = :transactionType', {
        transactionType: options.transactionType,
      });
    }
    if (options.status) {
      qb.andWhere('tx.status = :status', { status: options.status });
    }
    if (options.dateFrom) {
      qb.andWhere('tx.transactionDate >= :dateFrom', {
        dateFrom: `${options.dateFrom}T00:00:00.000+06:00`,
      });
    }
    if (options.dateTo) {
      qb.andWhere('tx.transactionDate <= :dateTo', {
        dateTo: `${options.dateTo}T23:59:59.999+06:00`,
      });
    }

    const [items, total] = await qb.getManyAndCount();
    return {
      items,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async listTransactionCommissions(options: {
    agentId?: number;
    channelCode?: MfsChannelCode;
    transactionType?: MfsTransactionType;
    commissionRate?: number;
    dateFrom?: string;
    dateTo?: string;
    page?: number;
    limit?: number;
  }) {
    const page = Math.max(1, options.page ?? 1);
    const limit = Math.min(100, Math.max(1, options.limit ?? 20));

    const qb = this.txCommRepo
      .createQueryBuilder('tc')
      .leftJoin('tc.agent', 'agent')
      .addSelect(['agent.id', 'agent.fullName', 'agent.email'])
      .leftJoinAndSelect('tc.mfsTransaction', 'tx')
      .orderBy('tc.commissionDate', 'DESC')
      .addOrderBy('tc.id', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    if (options.agentId) {
      qb.andWhere('tc.agentId = :agentId', { agentId: options.agentId });
    }
    if (options.channelCode) {
      qb.andWhere('tc.channelCode = :channelCode', {
        channelCode: options.channelCode,
      });
    }
    if (options.transactionType) {
      qb.andWhere('tc.transactionType = :transactionType', {
        transactionType: options.transactionType,
      });
    }
    if (options.commissionRate !== undefined) {
      qb.andWhere('tc.commissionRate = :rate', {
        rate: formatMoney(options.commissionRate),
      });
    }
    if (options.dateFrom) {
      qb.andWhere('tc.commissionDate >= :dateFrom', {
        dateFrom: options.dateFrom,
      });
    }
    if (options.dateTo) {
      qb.andWhere('tc.commissionDate <= :dateTo', { dateTo: options.dateTo });
    }

    const [items, total] = await qb.getManyAndCount();
    return {
      items,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async getAdminReports(options: {
    period?: 'daily' | 'weekly' | 'monthly';
    dateFrom?: string;
    dateTo?: string;
  }) {
    const period = options.period ?? 'daily';
    const now = new Date();
    const todayStr = getDhakaDateString(now);

    let fromDate = options.dateFrom;
    if (!fromDate) {
      if (period === 'weekly') {
        const d = new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000);
        fromDate = getDhakaDateString(d);
      } else if (period === 'monthly') {
        fromDate = `${todayStr.slice(0, 7)}-01`;
      } else {
        fromDate = todayStr;
      }
    }
    const toDate = options.dateTo ?? todayStr;

    const rows = await this.txCommRepo
      .createQueryBuilder('tc')
      .leftJoin('tc.agent', 'agent')
      .addSelect(['agent.id', 'agent.fullName', 'agent.email'])
      .where('tc.commissionDate >= :fromDate', { fromDate })
      .andWhere('tc.commissionDate <= :toDate', { toDate })
      .andWhere('tc.status != :rev', { rev: CommissionStatus.REVERSED })
      .getMany();

    let totalCashInVolume = new Decimal(0);
    let totalCashOutVolume = new Decimal(0);
    let totalCashInCommission = new Decimal(0);
    let totalCashOutCommission = new Decimal(0);

    const agentMap = new Map<
      number,
      {
        agentId: number;
        agentName: string;
        agentEmail: string;
        cashInVolume: Decimal;
        cashOutVolume: Decimal;
        cashInCommission: Decimal;
        cashOutCommission: Decimal;
        txCount: number;
      }
    >();

    for (const r of rows) {
      const amt = toDecimal(r.transactionAmount);
      const comm = toDecimal(r.commissionAmount);
      const entry = agentMap.get(r.agentId) ?? {
        agentId: r.agentId,
        agentName: r.agent?.fullName ?? `Agent #${r.agentId}`,
        agentEmail: r.agent?.email ?? '',
        cashInVolume: new Decimal(0),
        cashOutVolume: new Decimal(0),
        cashInCommission: new Decimal(0),
        cashOutCommission: new Decimal(0),
        txCount: 0,
      };

      entry.txCount += 1;
      if (r.transactionType === MfsTransactionType.CASH_IN) {
        totalCashInVolume = totalCashInVolume.plus(amt);
        totalCashInCommission = totalCashInCommission.plus(comm);
        entry.cashInVolume = entry.cashInVolume.plus(amt);
        entry.cashInCommission = entry.cashInCommission.plus(comm);
      } else {
        totalCashOutVolume = totalCashOutVolume.plus(amt);
        totalCashOutCommission = totalCashOutCommission.plus(comm);
        entry.cashOutVolume = entry.cashOutVolume.plus(amt);
        entry.cashOutCommission = entry.cashOutCommission.plus(comm);
      }

      agentMap.set(r.agentId, entry);
    }

    const agentPerformance = Array.from(agentMap.values()).map((a) => ({
      agentId: a.agentId,
      agentName: a.agentName,
      agentEmail: a.agentEmail,
      txCount: a.txCount,
      cashInVolume: formatMoney(a.cashInVolume),
      cashOutVolume: formatMoney(a.cashOutVolume),
      totalVolume: formatMoney(a.cashInVolume.plus(a.cashOutVolume)),
      cashInCommission: formatMoney(a.cashInCommission),
      cashOutCommission: formatMoney(a.cashOutCommission),
      totalCommission: formatMoney(
        a.cashInCommission.plus(a.cashOutCommission),
      ),
    }));

    return {
      period,
      dateFrom: fromDate,
      dateTo: toDate,
      totalTransactions: rows.length,
      totalCashInVolume: formatMoney(totalCashInVolume),
      totalCashOutVolume: formatMoney(totalCashOutVolume),
      totalEligibleVolume: formatMoney(
        totalCashInVolume.plus(totalCashOutVolume),
      ),
      totalCashInCommission: formatMoney(totalCashInCommission),
      totalCashOutCommission: formatMoney(totalCashOutCommission),
      totalCommission: formatMoney(
        totalCashInCommission.plus(totalCashOutCommission),
      ),
      agentPerformance,
    };
  }
}
