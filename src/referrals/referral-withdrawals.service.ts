import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Decimal } from 'decimal.js';
import { DataSource, IsNull, Repository } from 'typeorm';
import { AgentPaymentAccount } from '../agent-payment-accounts/agent-payment-accounts.entity.js';
import { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import { RedisCacheService } from '../redis/redis-cache.service.js';
import { AgentNotification } from '../mfs-commissions/entities/agent-notification.entity.js';
import { WithdrawalSetting } from '../withdrawals/entities/withdrawal-setting.entity.js';
import {
  WITHDRAWAL_WEEKDAYS,
  isWithdrawalDayMatching,
} from '../withdrawals/withdrawals.service.js';
import type {
  AdminReferralWithdrawalsQueryDto,
  CreateReferralWithdrawalDto,
  PayReferralWithdrawalDto,
} from './dto/referral.dto.js';
import { ReferralWalletLedger } from './entities/referral-wallet-ledger.entity.js';
import { ReferralWallet } from './entities/referral-wallet.entity.js';
import {
  type PaymentAccountSnapshot,
  ReferralWithdrawal,
  ReferralWithdrawalStatus,
} from './entities/referral-withdrawal.entity.js';

const REFERRAL_WITHDRAWAL_SETTING_ID = 2;

@Injectable()
export class ReferralWithdrawalsService {
  constructor(
    @InjectRepository(ReferralWallet)
    private readonly wallets: Repository<ReferralWallet>,
    @InjectRepository(ReferralWithdrawal)
    private readonly withdrawals: Repository<ReferralWithdrawal>,
    @InjectRepository(ReferralWalletLedger)
    private readonly ledger: Repository<ReferralWalletLedger>,
    @InjectRepository(AgentPaymentAccount)
    private readonly paymentAccounts: Repository<AgentPaymentAccount>,
    private readonly dataSource: DataSource,
    private readonly audit: AuditLogsService,
    @Optional() private readonly cache?: RedisCacheService,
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
        const setting = await this.settingRepo.findOne({
          where: { id: REFERRAL_WITHDRAWAL_SETTING_ID },
        });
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

  async getWithdrawalWindowStatus(now: Date = new Date()) {
    const schedule = await this.getWithdrawalSchedule();
    const isWindowOpen = isWithdrawalDayMatching(
      schedule.withdrawalDayIndex,
      now,
    );
    const dhakaMs = now.getTime() + 6 * 60 * 60 * 1000;
    const dhakaNow = new Date(dhakaMs);
    const dhakaDate = dhakaNow.toISOString().slice(0, 10);
    const secondsIntoDay =
      dhakaNow.getUTCHours() * 3600 +
      dhakaNow.getUTCMinutes() * 60 +
      dhakaNow.getUTCSeconds();
    const remainingSecondsInWindow = isWindowOpen
      ? Math.max(0, 24 * 3600 - secondsIntoDay)
      : 0;

    return {
      isWindowOpen,
      withdrawalDayIndex: schedule.withdrawalDayIndex,
      withdrawalDay: schedule.withdrawalDay,
      timezone: schedule.timezone,
      dhakaDate,
      remainingSecondsInWindow,
      updatedAt: schedule.updatedAt,
    };
  }

  async updateWithdrawalSchedule(
    actorId: number,
    withdrawalDayIndex: number,
    meta?: { ipAddress?: string; userAgent?: string },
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
          id: REFERRAL_WITHDRAWAL_SETTING_ID,
          withdrawalDayIndex,
          updatedByUserId: actorId,
        },
        ['id'],
      );
    }

    const nextDay = WITHDRAWAL_WEEKDAYS[withdrawalDayIndex] ?? 'Sunday';
    await this.audit.record({
      actorUserId: actorId,
      action: 'REFERRAL_WITHDRAWAL_SCHEDULE_UPDATED',
      module: 'referrals',
      description: `Updated weekly referral withdrawal day from ${previous.withdrawalDay} to ${nextDay}`,
      oldValues: {
        withdrawalDayIndex: previous.withdrawalDayIndex,
        withdrawalDay: previous.withdrawalDay,
      },
      newValues: {
        withdrawalDayIndex,
        withdrawalDay: nextDay,
      },
      ipAddress: meta?.ipAddress,
      userAgent: meta?.userAgent,
    });
    await this.cache?.delByPattern('referrals:*');

    return this.getWithdrawalSchedule();
  }

  async getAgentWallet(agentId: number) {
    const [wallet, accounts, withdrawalWindow] = await Promise.all([
      this.wallets.findOne({ where: { agentId } }),
      this.paymentAccounts.find({
        where: { agentId, isActive: true, deletedAt: IsNull() },
        order: { createdAt: 'DESC', id: 'DESC' },
      }),
      this.getWithdrawalWindowStatus(),
    ]);

    return {
      availableBalance: new Decimal(wallet?.availableBalance ?? 0).toFixed(2),
      reservedBalance: new Decimal(wallet?.reservedBalance ?? 0).toFixed(2),
      totalEarned: new Decimal(wallet?.totalEarned ?? 0).toFixed(2),
      totalWithdrawn: new Decimal(wallet?.totalWithdrawn ?? 0).toFixed(2),
      eligiblePaymentAccounts: accounts,
      withdrawalWindow,
    };
  }

  async createWithdrawal(
    agentId: number,
    dto: CreateReferralWithdrawalDto,
    now = new Date(),
  ) {
    const schedule = await this.getWithdrawalSchedule();
    if (!isWithdrawalDayMatching(schedule.withdrawalDayIndex, now)) {
      throw new BadRequestException(
        `Referral bonus withdrawals are only allowed on ${schedule.withdrawalDay}s (24-hour window, Asia/Dhaka time)`,
      );
    }

    const key = dto.idempotencyKey?.trim() || null;
    if (key) {
      const existing = await this.withdrawals.findOne({
        where: { idempotencyKey: key },
      });
      if (existing) {
        if (existing.agentId === agentId) return existing;
        throw new ConflictException('Idempotency key is already in use');
      }
    }

    let amount: Decimal;
    try {
      amount = new Decimal(dto.amount);
    } catch {
      throw new BadRequestException('Enter a valid positive withdrawal amount');
    }
    if (
      !amount.isFinite() ||
      amount.lte(0) ||
      amount.decimalPlaces() > 2 ||
      amount.gt('999999999999.99')
    ) {
      throw new BadRequestException('Enter a valid positive withdrawal amount');
    }

    const created = await this.dataSource.transaction(async (manager) => {
      const walletRepo = manager.getRepository(ReferralWallet);
      const withdrawalRepo = manager.getRepository(ReferralWithdrawal);
      const ledgerRepo = manager.getRepository(ReferralWalletLedger);
      const accountRepo = manager.getRepository(AgentPaymentAccount);

      await walletRepo
        .createQueryBuilder()
        .insert()
        .values({
          agentId,
          availableBalance: '0.00',
          reservedBalance: '0.00',
          totalEarned: '0.00',
          totalWithdrawn: '0.00',
        })
        .orIgnore()
        .execute();

      const wallet = await walletRepo
        .createQueryBuilder('rw')
        .setLock('pessimistic_write')
        .where('rw.agentId = :agentId', { agentId })
        .getOne();

      if (!wallet) {
        throw new ConflictException('Could not lock referral wallet');
      }

      const availableBefore = new Decimal(wallet.availableBalance);
      if (amount.gt(availableBefore)) {
        throw new BadRequestException(
          `Requested amount exceeds available referral balance (৳${availableBefore.toFixed(2)})`,
        );
      }

      const paymentAccount = await accountRepo.findOne({
        where: {
          id: dto.paymentAccountId,
          agentId,
          isActive: true,
          deletedAt: IsNull(),
        },
      });
      if (!paymentAccount) {
        throw new BadRequestException(
          'Select one of your active saved payment accounts',
        );
      }

      const paymentMethod = (
        paymentAccount.methodType === 'BANK'
          ? paymentAccount.bankName || 'Bank'
          : paymentAccount.providerName || 'Mobile Banking'
      ).slice(0, 50);

      const accountDetails = [
        paymentAccount.accountHolderName,
        paymentAccount.accountNumber,
        paymentAccount.accountOwnership === 'PERSONAL' ? 'Personal' : 'Agent',
        paymentAccount.methodType === 'BANK'
          ? paymentAccount.bankAccountType
          : null,
        paymentAccount.methodType === 'BANK' ? paymentAccount.branchName : null,
      ]
        .filter(Boolean)
        .join(' · ');

      const snapshot: PaymentAccountSnapshot = {
        id: paymentAccount.id,
        methodType: paymentAccount.methodType,
        providerName: paymentAccount.providerName,
        accountHolderName: paymentAccount.accountHolderName,
        accountNumber: paymentAccount.accountNumber,
        accountOwnership: paymentAccount.accountOwnership,
        bankName: paymentAccount.bankName,
        bankAccountType: paymentAccount.bankAccountType,
        branchName: paymentAccount.branchName,
        routingNumber: paymentAccount.routingNumber,
        swiftCode: paymentAccount.swiftCode,
      };

      const availableAfter = availableBefore.minus(amount);
      const reservedBefore = new Decimal(wallet.reservedBalance);
      const reservedAfter = reservedBefore.plus(amount);

      wallet.availableBalance = availableAfter.toFixed(2);
      wallet.reservedBalance = reservedAfter.toFixed(2);
      await walletRepo.save(wallet);

      const savedWithdrawal = await withdrawalRepo.save(
        withdrawalRepo.create({
          agentId,
          paymentAccountId: paymentAccount.id,
          amount: amount.toFixed(2),
          paymentMethod,
          accountDetails,
          paymentAccountSnapshot: snapshot,
          status: ReferralWithdrawalStatus.PENDING,
          idempotencyKey: key,
          requestDate: now,
        }),
      );

      await ledgerRepo.save(
        ledgerRepo.create({
          agentId,
          entryType: 'WITHDRAWAL_RESERVE',
          referralRewardId: null,
          referralWithdrawalId: savedWithdrawal.id,
          amount: amount.toFixed(2),
          availableBefore: availableBefore.toFixed(2),
          availableAfter: availableAfter.toFixed(2),
          reservedBefore: reservedBefore.toFixed(2),
          reservedAfter: reservedAfter.toFixed(2),
          description: `Reserved ৳${amount.toFixed(2)} for referral withdrawal #${savedWithdrawal.id}`,
          performedById: agentId,
          idempotencyKey: `REFERRAL-WD-RESERVE-${savedWithdrawal.id}`,
        }),
      );

      return savedWithdrawal;
    });

    await this.audit.record({
      actorUserId: agentId,
      targetUserId: agentId,
      action: 'REFERRAL_WITHDRAWAL_REQUESTED',
      module: 'referrals',
      description: `Agent requested referral bonus withdrawal #${created.id} for ৳${created.amount}`,
      newValues: {
        withdrawalId: created.id,
        amount: created.amount,
        paymentMethod: created.paymentMethod,
      },
    });
    await this.cache?.delByPattern('referrals:*');

    return created;
  }

  async listAgentWithdrawals(agentId: number, page = 1, limit = 10, search?: string) {
    const safePage = Math.max(1, page);
    const safeLimit = Math.min(100, Math.max(1, limit));
    const query = this.withdrawals
      .createQueryBuilder('rw')
      .where('rw.agentId = :agentId', { agentId });
    if (search?.trim()) {
      const term = `%${search.trim()}%`;
      query.andWhere(
        '(CAST(rw.id AS TEXT) ILIKE :term OR rw.status ILIKE :term OR rw.paymentMethod ILIKE :term OR rw.paymentReference ILIKE :term OR rw.accountDetails ILIKE :term)',
        { term },
      );
    }
    const [items, total] = await query
      .orderBy('rw.createdAt', 'DESC')
      .addOrderBy('rw.id', 'DESC')
      .skip((safePage - 1) * safeLimit)
      .take(safeLimit)
      .getManyAndCount();

    return {
      items,
      total,
      page: safePage,
      limit: safeLimit,
      totalPages: Math.ceil(total / safeLimit),
    };
  }

  async listAdminWithdrawals(query: AdminReferralWithdrawalsQueryDto) {
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(100, Math.max(1, query.limit ?? 20));

    const qb = this.withdrawals
      .createQueryBuilder('rw')
      .leftJoinAndSelect('rw.agent', 'agent')
      .leftJoin('referral_wallets', 'wallet', 'wallet.agent_id = rw.agent_id')
      .addSelect([
        'wallet.available_balance AS "walletAvailableBalance"',
        'wallet.reserved_balance AS "walletReservedBalance"',
      ]);

    if (query.status) {
      qb.andWhere('rw.status = :status', { status: query.status });
    }
    if (query.from) {
      qb.andWhere('rw.createdAt >= :from', { from: query.from });
    }
    if (query.to) {
      const normalizedTo = /^\d{4}-\d{2}-\d{2}$/.test(query.to.trim())
        ? `${query.to.trim()}T23:59:59.999Z`
        : query.to;
      qb.andWhere('rw.createdAt <= :to', { to: normalizedTo });
    }
    if (query.search?.trim()) {
      const s = `%${query.search.trim()}%`;
      qb.andWhere(
        '(agent.fullName ILIKE :s OR agent.email ILIKE :s OR agent.referralCode ILIKE :s OR rw.paymentReference ILIKE :s)',
        { s },
      );
    }

    const total = await qb.getCount();
    if (total === 0) {
      return { items: [], total: 0, page, limit, totalPages: 0 };
    }

    const { entities, raw } = await qb
      .orderBy('rw.createdAt', 'DESC')
      .addOrderBy('rw.id', 'DESC')
      .skip((page - 1) * limit)
      .take(limit)
      .getRawAndEntities();

    const items = entities.map((entity, idx) => ({
      id: entity.id,
      agentId: entity.agentId,
      agent: entity.agent
        ? {
            id: entity.agent.id,
            fullName: entity.agent.fullName,
            email: entity.agent.email,
            phone: entity.agent.phone,
            referralCode: entity.agent.referralCode,
          }
        : null,
      amount: entity.amount,
      paymentMethod: entity.paymentMethod,
      accountDetails: entity.accountDetails,
      paymentAccountSnapshot: entity.paymentAccountSnapshot,
      status: entity.status,
      paymentReference: entity.paymentReference,
      proofImageUrl: entity.proofImageUrl,
      adminId: entity.adminId,
      adminRemarks: entity.adminRemarks,
      requestDate: entity.requestDate,
      processedDate: entity.processedDate,
      createdAt: entity.createdAt,
      walletAvailableBalance: new Decimal(
        (raw[idx]?.walletAvailableBalance as string | undefined) ?? 0,
      ).toFixed(2),
      walletReservedBalance: new Decimal(
        (raw[idx]?.walletReservedBalance as string | undefined) ?? 0,
      ).toFixed(2),
    }));

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async payWithdrawal(
    adminId: number,
    id: number,
    dto: PayReferralWithdrawalDto,
    now = new Date(),
  ) {
    const updated = await this.dataSource.transaction(async (manager) => {
      const withdrawalRepo = manager.getRepository(ReferralWithdrawal);
      const walletRepo = manager.getRepository(ReferralWallet);
      const ledgerRepo = manager.getRepository(ReferralWalletLedger);
      const notificationRepo = manager.getRepository(AgentNotification);

      const withdrawal = await withdrawalRepo
        .createQueryBuilder('rw')
        .setLock('pessimistic_write')
        .where('rw.id = :id', { id })
        .getOne();

      if (!withdrawal) {
        throw new NotFoundException('Referral withdrawal request not found');
      }
      if (
        withdrawal.status !== ReferralWithdrawalStatus.PENDING &&
        withdrawal.status !== ReferralWithdrawalStatus.PROCESSING
      ) {
        throw new ConflictException(
          'Referral withdrawal request has already been processed',
        );
      }

      const wallet = await walletRepo
        .createQueryBuilder('w')
        .setLock('pessimistic_write')
        .where('w.agentId = :agentId', { agentId: withdrawal.agentId })
        .getOne();

      if (!wallet) {
        throw new ConflictException('Agent referral wallet not found');
      }

      const amount = new Decimal(withdrawal.amount);
      const reservedBefore = new Decimal(wallet.reservedBalance);
      if (reservedBefore.lt(amount)) {
        throw new ConflictException(
          'Reserved balance is insufficient to finalize this withdrawal',
        );
      }

      const reservedAfter = reservedBefore.minus(amount);
      const totalWithdrawnAfter = new Decimal(wallet.totalWithdrawn).plus(
        amount,
      );

      wallet.reservedBalance = reservedAfter.toFixed(2);
      wallet.totalWithdrawn = totalWithdrawnAfter.toFixed(2);
      await walletRepo.save(wallet);

      withdrawal.status = ReferralWithdrawalStatus.PAID;
      withdrawal.adminId = adminId;
      withdrawal.processedDate = now;
      withdrawal.paymentReference = dto.paymentReference?.trim() || null;
      withdrawal.proofImageUrl = dto.proofImageUrl?.trim() || null;
      withdrawal.adminRemarks = dto.remarks?.trim() || null;
      const saved = await withdrawalRepo.save(withdrawal);

      await ledgerRepo.save(
        ledgerRepo.create({
          agentId: withdrawal.agentId,
          entryType: 'WITHDRAWAL_PAID',
          referralRewardId: null,
          referralWithdrawalId: saved.id,
          amount: amount.toFixed(2),
          availableBefore: wallet.availableBalance,
          availableAfter: wallet.availableBalance,
          reservedBefore: reservedBefore.toFixed(2),
          reservedAfter: reservedAfter.toFixed(2),
          description: `Paid referral withdrawal #${saved.id}${saved.paymentReference ? ` (Ref: ${saved.paymentReference})` : ''}`,
          performedById: adminId,
          idempotencyKey: `REFERRAL-WD-PAID-${saved.id}`,
        }),
      );

      await notificationRepo.save(
        notificationRepo.create({
          agentId: withdrawal.agentId,
          mfsTransactionId: null,
          securityDepositPaymentId: null,
          notificationType: 'REFERRAL_WITHDRAWAL_PAID',
          title: 'Referral withdrawal paid',
          message: `Your referral bonus withdrawal #${saved.id} of ৳${saved.amount} has been marked as PAID.${saved.paymentReference ? ` Ref: ${saved.paymentReference}` : ''}`,
          isRead: false,
        }),
      );

      return saved;
    });

    await this.audit.record({
      actorUserId: adminId,
      targetUserId: updated.agentId,
      action: 'REFERRAL_WITHDRAWAL_PAID',
      module: 'referrals',
      description: `Admin marked referral withdrawal #${id} (৳${updated.amount}) as PAID`,
      newValues: {
        withdrawalId: id,
        amount: updated.amount,
        paymentReference: updated.paymentReference,
        status: updated.status,
      },
    });
    await this.cache?.delByPattern('referrals:*');

    return updated;
  }

  async rejectWithdrawal(
    adminId: number,
    id: number,
    reason: string,
    now = new Date(),
  ) {
    if (!reason?.trim()) {
      throw new BadRequestException('Rejection reason is required');
    }

    const updated = await this.dataSource.transaction(async (manager) => {
      const withdrawalRepo = manager.getRepository(ReferralWithdrawal);
      const walletRepo = manager.getRepository(ReferralWallet);
      const ledgerRepo = manager.getRepository(ReferralWalletLedger);
      const notificationRepo = manager.getRepository(AgentNotification);

      const withdrawal = await withdrawalRepo
        .createQueryBuilder('rw')
        .setLock('pessimistic_write')
        .where('rw.id = :id', { id })
        .getOne();

      if (!withdrawal) {
        throw new NotFoundException('Referral withdrawal request not found');
      }
      if (
        withdrawal.status !== ReferralWithdrawalStatus.PENDING &&
        withdrawal.status !== ReferralWithdrawalStatus.PROCESSING
      ) {
        throw new ConflictException(
          'Referral withdrawal request has already been processed',
        );
      }

      const wallet = await walletRepo
        .createQueryBuilder('w')
        .setLock('pessimistic_write')
        .where('w.agentId = :agentId', { agentId: withdrawal.agentId })
        .getOne();

      if (!wallet) {
        throw new ConflictException('Agent referral wallet not found');
      }

      const amount = new Decimal(withdrawal.amount);
      const reservedBefore = new Decimal(wallet.reservedBalance);
      if (reservedBefore.lt(amount)) {
        throw new ConflictException(
          'Reserved balance is inconsistent for withdrawal release',
        );
      }

      const availableBefore = new Decimal(wallet.availableBalance);
      const availableAfter = availableBefore.plus(amount);
      const reservedAfter = reservedBefore.minus(amount);

      wallet.availableBalance = availableAfter.toFixed(2);
      wallet.reservedBalance = reservedAfter.toFixed(2);
      await walletRepo.save(wallet);

      withdrawal.status = ReferralWithdrawalStatus.REJECTED;
      withdrawal.adminId = adminId;
      withdrawal.processedDate = now;
      withdrawal.adminRemarks = reason.trim();
      const saved = await withdrawalRepo.save(withdrawal);

      await ledgerRepo.save(
        ledgerRepo.create({
          agentId: withdrawal.agentId,
          entryType: 'WITHDRAWAL_RELEASE',
          referralRewardId: null,
          referralWithdrawalId: saved.id,
          amount: amount.toFixed(2),
          availableBefore: availableBefore.toFixed(2),
          availableAfter: availableAfter.toFixed(2),
          reservedBefore: reservedBefore.toFixed(2),
          reservedAfter: reservedAfter.toFixed(2),
          description: `Released reserved ৳${amount.toFixed(2)} for rejected referral withdrawal #${saved.id}`,
          performedById: adminId,
          idempotencyKey: `REFERRAL-WD-RELEASE-${saved.id}`,
        }),
      );

      await notificationRepo.save(
        notificationRepo.create({
          agentId: withdrawal.agentId,
          mfsTransactionId: null,
          securityDepositPaymentId: null,
          notificationType: 'REFERRAL_WITHDRAWAL_REJECTED',
          title: 'Referral withdrawal rejected',
          message: `Your referral bonus withdrawal #${saved.id} of ৳${saved.amount} was rejected and ৳${saved.amount} was returned to your referral wallet. Reason: ${saved.adminRemarks}`,
          isRead: false,
        }),
      );

      return saved;
    });

    await this.audit.record({
      actorUserId: adminId,
      targetUserId: updated.agentId,
      action: 'REFERRAL_WITHDRAWAL_REJECTED',
      module: 'referrals',
      description: `Admin rejected referral withdrawal #${id}: ${updated.adminRemarks}`,
      newValues: {
        withdrawalId: id,
        amount: updated.amount,
        status: updated.status,
        reason: updated.adminRemarks,
      },
    });
    await this.cache?.delByPattern('referrals:*');

    return updated;
  }

  async getAdminAuditLedger(page = 1, limit = 20, search?: string) {
    const safePage = Math.max(1, page);
    const safeLimit = Math.min(100, Math.max(1, limit));

    const qb = this.ledger
      .createQueryBuilder('l')
      .leftJoin('users', 'agent', 'agent.id = l.agentId')
      .leftJoin('users', 'actor', 'actor.id = l.performedById');

    if (search?.trim()) {
      const s = `%${search.trim()}%`;
      qb.andWhere(
        '(agent.fullName ILIKE :s OR agent.referralCode ILIKE :s OR l.description ILIKE :s OR l.entryType ILIKE :s)',
        { s },
      );
    }

    const total = await qb.getCount();
    if (total === 0) {
      return {
        items: [],
        total: 0,
        page: safePage,
        limit: safeLimit,
        totalPages: 0,
      };
    }

    const items = await qb
      .select([
        'l.id AS "id"',
        'l.createdAt AS "createdAt"',
        'l.entryType AS "entryType"',
        'l.amount AS "amount"',
        'l.availableBefore AS "availableBefore"',
        'l.availableAfter AS "availableAfter"',
        'l.reservedBefore AS "reservedBefore"',
        'l.reservedAfter AS "reservedAfter"',
        'l.description AS "description"',
        'l.referralRewardId AS "referralRewardId"',
        'l.referralWithdrawalId AS "referralWithdrawalId"',
        'agent.id AS "agentId"',
        'agent.fullName AS "agentName"',
        'agent.referralCode AS "agentReferralCode"',
        'actor.fullName AS "performedByName"',
      ])
      .orderBy('l.createdAt', 'DESC')
      .addOrderBy('l.id', 'DESC')
      .offset((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .getRawMany();

    return {
      items,
      total,
      page: safePage,
      limit: safeLimit,
      totalPages: Math.ceil(total / safeLimit),
    };
  }
}
