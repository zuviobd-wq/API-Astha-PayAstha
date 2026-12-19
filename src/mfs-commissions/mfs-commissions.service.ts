import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Decimal } from 'decimal.js';
import { DataSource, In, IsNull, Not, Repository } from 'typeorm';
import { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import { AuditLog } from '../audit-logs/entities/audit-log.entity.js';
import { CommissionLedger } from '../commissions/entities/commission-ledger.entity.js';
import { Commission } from '../commissions/entities/commission.entity.js';
import { InvestmentPlan } from '../investment-plans/entities/investment-plan.entity.js';
import { CategoryTier } from '../common/enums/category-tier.enum.js';
import { AgentCategory } from '../common/enums/agent-category.enum.js';
import { RoleName } from '../common/enums/role-name.enum.js';
import { UserStatus } from '../common/enums/user-status.enum.js';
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
  PlanStatus,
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
import { PaymentMethod } from '../payment-methods/entities/payment-method.entity.js';
import { AgentPaymentAccount } from '../agent-payment-accounts/agent-payment-accounts.entity.js';
import { Withdrawal } from '../withdrawals/entities/withdrawal.entity.js';
import { assertSecurityDepositApproved } from '../security-deposits/security-deposit-access.js';
import type {
  CreateMfsTransactionDto,
  CreateAdminCashInDto,
  CreateAdminCashOutDto,
  CreateAdminCashOperationRequestDto,
  CreateAgentCashInRequestDto,
  RejectAgentCashInRequestDto,
  SubmitAdminCashOperationProofDto,
  UpdateMfsTransactionStatusDto,
  UpdatePaymentChannelDto,
  UpsertMfsCommissionSettingDto,
  VerifyMfsTransactionDto,
} from './dto/mfs-commission.dto.js';
import { MfsCommissionSetting } from './entities/mfs-commission-setting.entity.js';
import { AgentBalance } from './entities/agent-balance.entity.js';
import { AgentBalanceLedger, type AgentBalanceEntryType } from './entities/agent-balance-ledger.entity.js';
import { AgentNotification } from './entities/agent-notification.entity.js';
import { MfsTransaction } from './entities/mfs-transaction.entity.js';
import { MfsTransactionMessage } from './entities/mfs-transaction-message.entity.js';
import { PaymentChannel } from './entities/payment-channel.entity.js';
import { TransactionCommission } from './entities/transaction-commission.entity.js';
import { TransactionVerification } from './entities/transaction-verification.entity.js';
import type { CreateMfsTransactionMessageDto } from './dto/create-mfs-transaction-message.dto.js';
import { basename } from 'node:path';
import {
  generateMfsTransactionCode,
  getDhakaDateString,
  getDhakaDayStart,
  getWindowStart,
} from './utils/mfs-date.util.js';
import {
  isValidTransactionMessageImage,
  type TransactionMessageFile,
} from './utils/mfs-attachment.util.js';
import {
  fetchAgentNotificationHistory,
  fetchAgentNotifications,
  markAgentNotificationAsRead,
} from './services/mfs-notifications.helper.js';
import {
  fetchAdminDashboardSummary,
  fetchAdminReports,
} from './services/mfs-reports.helper.js';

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
  ) { }

  private generateTransactionCode(): string {
    return generateMfsTransactionCode();
  }

  private async lockAgentBalance(manager: import('typeorm').EntityManager, agentId: number) {
    const repo = manager.getRepository(AgentBalance);
    let balance = await repo.createQueryBuilder('balance')
      .setLock('pessimistic_write')
      .where('balance.agentId = :agentId', { agentId })
      .getOne();
    if (!balance) {
      balance = await repo.save(repo.create({
        agentId,
        balance: '0.00',
        reservedBalance: '0.00',
      }));
    }
    return balance;
  }

  private async applyBalanceChange(
    manager: import('typeorm').EntityManager,
    tx: MfsTransaction,
    entryType: AgentBalanceEntryType,
    balanceDelta: Decimal,
    reservedDelta: Decimal,
    description: string,
  ) {
    const account = await this.lockAgentBalance(manager, tx.agentId);
    const balanceBefore = toDecimal(account.balance);
    const reservedBefore = toDecimal(account.reservedBalance);
    const balanceAfter = balanceBefore.plus(balanceDelta);
    const reservedAfter = reservedBefore.plus(reservedDelta);
    if (balanceAfter.lt(0) || reservedAfter.lt(0)) {
      throw new ConflictException('Agent balance changed and cannot cover this transaction');
    }

    account.balance = formatMoney(balanceAfter);
    account.reservedBalance = formatMoney(reservedAfter);
    await manager.getRepository(AgentBalance).save(account);

    tx.balanceBefore = formatMoney(balanceBefore);
    tx.balanceAfter = formatMoney(balanceAfter);
    await manager.getRepository(MfsTransaction).save(tx);

    const ledgerRepo = manager.getRepository(AgentBalanceLedger);
    await ledgerRepo.save(ledgerRepo.create({
      agentId: tx.agentId,
      mfsTransactionId: tx.id,
      entryType,
      amount: formatMoney(toDecimal(tx.amount)),
      balanceBefore: formatMoney(balanceBefore),
      balanceAfter: formatMoney(balanceAfter),
      reservedBefore: formatMoney(reservedBefore),
      reservedAfter: formatMoney(reservedAfter),
      description,
    }));
    return account;
  }

  private assertTierACategory(category: InvestmentPlan) {
    if (category.categoryTier !== CategoryTier.A) {
      throw new BadRequestException('This balance cycle operation requires a Tier A category');
    }
  }

  private assertAgentCategory(agent: User, category: InvestmentPlan) {
    if (!agent.agentCategoryId || category.id !== agent.agentCategoryId) {
      throw new BadRequestException('Selected category must be the service category assigned to this agent');
    }
    if (!agent.agentCategory || String(category.categoryTier) !== String(agent.agentCategory)) {
      throw new BadRequestException(`The assigned service category must match this agent's Category ${agent.agentCategory ?? 'A/B'} account`);
    }
  }

  private async allocateCycleNumber(
    manager: import('typeorm').EntityManager,
    agentId: number,
    transactionType: MfsTransactionType,
  ) {
    const repo = manager.getRepository(MfsTransaction);
    if (transactionType === MfsTransactionType.CASH_OUT) {
      const lastCashIn = await repo.findOne({
        where: {
          agentId,
          transactionType: MfsTransactionType.CASH_IN,
          status: MfsTransactionStatus.COMPLETED,
        },
        order: { createdAt: 'DESC', id: 'DESC' },
      });
      return lastCashIn?.cycleNumber ?? 0;
    }

    const count = await repo.createQueryBuilder('tx')
      .where('tx.agentId = :agentId', { agentId })
      .andWhere('tx.transactionType = :type', { type: MfsTransactionType.CASH_IN })
      .andWhere('tx.status IN (:...statuses)', {
        statuses: [MfsTransactionStatus.PENDING, MfsTransactionStatus.PROCESSING, MfsTransactionStatus.COMPLETED],
      })
      .getCount();
    return count + 1;
  }

  private async createAgentNotification(
    manager: import('typeorm').EntityManager,
    tx: MfsTransaction,
    notificationType: string,
    title: string,
    message: string,
  ) {
    const repo = manager.getRepository(AgentNotification);
    const existing = await repo.findOne({ where: { mfsTransactionId: tx.id, notificationType } });
    if (existing) return existing;
    return repo.save(repo.create({
      agentId: tx.agentId,
      mfsTransactionId: tx.id,
      notificationType,
      title,
      message,
      isRead: false,
    }));
  }

  private async recordAdminFinancialAudit(
    manager: import('typeorm').EntityManager,
    actor: AuthenticatedUser,
    tx: MfsTransaction,
    action: string,
    description: string,
    meta: RequestMeta,
  ) {
    const auditRepo = manager.getRepository(AuditLog);
    await auditRepo.save(auditRepo.create({
      actorUserId: actor.id,
      targetUserId: tx.agentId,
      action,
      module: 'agent_balance_cycle',
      description,
      oldValues: tx.balanceBefore ? { balance: tx.balanceBefore } : null,
      newValues: {
        transactionId: tx.id,
        transactionCode: tx.transactionCode,
        categoryId: tx.categoryId,
        categoryTier: tx.categoryTierSnapshot,
        transactionType: tx.transactionType,
        amount: tx.amount,
        commissionRate: tx.commissionRate,
        commissionAmount: tx.commissionAmount,
        balanceBefore: tx.balanceBefore,
        balanceAfter: tx.balanceAfter,
        notes: tx.notes,
        rejectionReason: tx.rejectionReason,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    }));
  }

  private async creditTransactionCommission(
    manager: import('typeorm').EntityManager,
    tx: MfsTransaction,
  ) {
    const commRepo = manager.getRepository(TransactionCommission);
    const existing = await commRepo.findOne({ where: { mfsTransactionId: tx.id } });
    if (existing) return existing;

    const commission = await commRepo.save(commRepo.create({
      agentId: tx.agentId,
      mfsTransactionId: tx.id,
      transactionType: tx.transactionType,
      channelCode: tx.channelCode as MfsChannelCode,
      transactionAmount: tx.amount,
      commissionRate: tx.commissionRate,
      commissionAmount: tx.commissionAmount,
      commissionDate: getDhakaDateString(tx.transactionDate),
      status: CommissionStatus.AVAILABLE,
    }));

    const userRepo = manager.getRepository(User);
    if (typeof userRepo?.createQueryBuilder === 'function') {
      await userRepo
        .createQueryBuilder('u')
        .setLock('pessimistic_write')
        .where('u.id = :id', { id: tx.agentId })
        .getOne();
    }

    const ledgerRepo = manager.getRepository(CommissionLedger);
    const latest = await ledgerRepo.createQueryBuilder('entry')
      .setLock('pessimistic_write')
      .where('entry.agentId = :agentId', { agentId: tx.agentId })
      .andWhere('entry.commissionModel = :model', { model: CommissionModelType.TRANSACTION })
      .orderBy('entry.id', 'DESC')
      .getOne();
    const balanceAfter = toDecimal(latest?.balanceAfter ?? 0).plus(toDecimal(tx.commissionAmount));
    await ledgerRepo.save(ledgerRepo.create({
      agentId: tx.agentId,
      commissionModel: CommissionModelType.TRANSACTION,
      entryType: LedgerEntryType.COMMISSION_CREDIT,
      amount: tx.commissionAmount,
      balanceAfter: formatMoney(balanceAfter),
      referenceType: 'TRANSACTION_COMMISSION',
      referenceId: commission.id,
      description: `${tx.transactionType} commission (${tx.commissionRate}%) for ${tx.transactionCode}`,
    }));
    return commission;
  }

  async getAgentBalance(agentId: number) {
    const account = await this.dataSource.getRepository(AgentBalance).findOne({ where: { agentId } });
    return {
      balance: account?.balance ?? '0.00',
      reservedBalance: account?.reservedBalance ?? '0.00',
      totalBalance: formatMoney(toDecimal(account?.balance ?? 0).plus(toDecimal(account?.reservedBalance ?? 0))),
      updatedAt: account?.updatedAt ?? null,
    };
  }

  async createAgentCashInRequest(
    actor: AuthenticatedUser,
    dto: CreateAgentCashInRequestDto,
    meta: RequestMeta,
    now: Date = new Date(),
  ) {
    await assertSecurityDepositApproved(this.dataSource, actor.id);
    const reference = dto.externalReferenceId.trim();
    const idempotencyKey = dto.idempotencyKey.trim();
    const existing = await this.txRepo.findOne({ where: { idempotencyKey } });
    if (existing) {
      if (existing.agentId === actor.id && existing.externalReferenceId === reference && existing.amount === formatMoney(dto.amount)) return existing;
      throw new ConflictException('Idempotency key has already been used for another request');
    }

    try {
      const saved = await this.dataSource.transaction(async (manager) => {
        const user = await manager.getRepository(User).createQueryBuilder('user')
          .innerJoinAndSelect('user.role', 'role')
          .setLock('pessimistic_write')
          .where('user.id = :id', { id: actor.id })
          .getOne();
        if (!user || user.status !== UserStatus.ACTIVE || ![RoleName.AGENT, RoleName.STAR].includes(user.role.name as RoleName)) {
          throw new BadRequestException('An active agent account is required to submit a Cash-in request');
        }

        const category = await manager.getRepository(InvestmentPlan).findOne({
          where: { id: dto.categoryId, status: PlanStatus.ACTIVE, deletedAt: IsNull() },
        });
        if (!category) throw new BadRequestException('Selected category is not published');
        this.assertTierACategory(category);
        this.assertAgentCategory(user, category);

        const paymentMethod = await manager.getRepository(PaymentMethod).findOne({
          where: { id: dto.paymentMethodId, status: PlanStatus.ACTIVE, deletedAt: IsNull() },
        });
        if (!paymentMethod) throw new BadRequestException('Selected payment method is not active');

        const amount = toDecimal(dto.amount);
        if (amount.lt(toDecimal(category.minAmount)) || amount.gt(toDecimal(category.maxAmount))) {
          throw new BadRequestException(`Amount must be between ৳${formatMoney(category.minAmount)} and ৳${formatMoney(category.maxAmount)}`);
        }
        const balance = await this.lockAgentBalance(manager, user.id);
        const pendingCashIns = await this.getPendingCashInAmount(manager, user.id, now);
        const depositLimit = toDecimal(user.securityDepositAmount ?? 0);
        const cashInCapacity = Decimal.max(
          0,
          depositLimit.minus(toDecimal(balance.balance)).minus(pendingCashIns),
        );
        if (amount.gt(cashInCapacity)) {
          throw new BadRequestException(
            `Cash-in exceeds your available security-deposit limit. Maximum cash-in: ৳${formatMoney(cashInCapacity)}`,
          );
        }
        const dailyRemaining = await this.getAdminCashOperationDailyRemaining(
          manager,
          user.id,
          MfsTransactionType.CASH_IN,
          now,
        );
        if (dailyRemaining !== null && amount.gt(dailyRemaining)) {
          throw new BadRequestException(
            `Cash-in exceeds your daily remaining limit of ৳${formatMoney(dailyRemaining)}.`,
          );
        }
        const rate = '0.00';
        const commissionAmount = '0.00';
        const transactionCode = this.generateTransactionCode();
        const methodCode = String(paymentMethod.methodName).toUpperCase().replace(/[^A-Z0-9_]/g, '_').slice(0, 30);
        const repo = manager.getRepository(MfsTransaction);
        const tx = await repo.save(repo.create({
          transactionCode,
          agentId: user.id,
          categoryId: category.id,
          categoryTierSnapshot: category.categoryTier,
          paymentChannelId: null,
          paymentMethodId: paymentMethod.id,
          channelCode: methodCode,
          transactionType: MfsTransactionType.CASH_IN,
          amount: formatMoney(amount),
          externalReferenceId: reference,
          customerReference: dto.senderAccountNumber.trim(),
          senderAccountNumber: dto.senderAccountNumber.trim(),
          paymentScreenshotUrl: dto.paymentScreenshotUrl.trim(),
          performedById: user.id,
          cycleNumber: await this.allocateCycleNumber(manager, user.id, MfsTransactionType.CASH_IN),
          transactionDate: now,
          verificationStatus: MfsVerificationStatus.UNVERIFIED,
          status: MfsTransactionStatus.PENDING,
          commissionRate: formatMoney(rate),
          commissionAmount,
          commissionGenerated: false,
          notes: dto.notes?.trim() ?? null,
          rejectionReason: null,
          balanceBefore: null,
          balanceAfter: null,
          idempotencyKey,
        }));
        await manager.getRepository(AuditLog).save(manager.getRepository(AuditLog).create({
          actorUserId: user.id,
          targetUserId: user.id,
          action: 'AGENT_CASH_IN_REQUESTED',
          module: 'agent_balance_cycle',
          description: `Submitted Tier A Cash-in request ${tx.transactionCode}`,
          oldValues: null,
          newValues: { transactionId: tx.id, categoryId: category.id, amount: tx.amount, paymentMethodId: paymentMethod.id, externalReferenceId: reference },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        }));
        return tx;
      });
      return saved;
    } catch (error) {
      const databaseError = error as { code?: string; constraint?: string };
      if (databaseError.code === '23505') {
        const duplicate = await this.txRepo.findOne({ where: [{ idempotencyKey }, { externalReferenceId: reference }] });
        if (duplicate?.agentId === actor.id && duplicate.idempotencyKey === idempotencyKey && duplicate.externalReferenceId === reference) return duplicate;
        throw new ConflictException('Duplicate payment transaction reference or request key');
      }
      throw error;
    }
  }

  async performAdminCashOut(
    actor: AuthenticatedUser,
    agentId: number,
    dto: CreateAdminCashOutDto,
    meta: RequestMeta,
    now: Date = new Date(),
  ) {
    const idempotencyKey = dto.idempotencyKey.trim();
    const existing = await this.txRepo.findOne({ where: { idempotencyKey } });
    if (existing) {
      if (existing.agentId === agentId && existing.performedById === actor.id && existing.transactionType === MfsTransactionType.CASH_OUT && existing.categoryId === dto.categoryId && existing.amount === formatMoney(dto.amount)) return existing;
      throw new ConflictException('Idempotency key has already been used for another operation');
    }

    try {
      const result = await this.dataSource.transaction(async (manager) => {
        const agent = await manager.getRepository(User).createQueryBuilder('user')
          .innerJoinAndSelect('user.role', 'role')
          .where('user.id = :agentId', { agentId })
          .andWhere('user.status = :status', { status: UserStatus.ACTIVE })
          .setLock('pessimistic_write')
          .getOne();
        if (!agent || ![RoleName.AGENT, RoleName.STAR].includes(agent.role.name as RoleName)) {
          throw new NotFoundException('Active agent not found');
        }
        const category = await manager.getRepository(InvestmentPlan).findOne({
          where: { id: dto.categoryId, status: PlanStatus.ACTIVE, deletedAt: IsNull() },
        });
        if (!category) throw new BadRequestException('Selected category is not published');
        this.assertAgentCategory(agent, category);
        const amount = toDecimal(dto.amount);

        const balance = await this.lockAgentBalance(manager, agentId);
        const pendingCashOuts = await this.getPendingAdminCashOperationAmount(
          manager,
          agentId,
          MfsTransactionType.CASH_OUT,
          now,
        );
        const cashOutCapacity = Decimal.max(
          0,
          toDecimal(balance.balance).minus(pendingCashOuts),
        );
        if (amount.gt(cashOutCapacity)) {
          throw new BadRequestException(
            `Insufficient available balance. Available: ৳${formatMoney(cashOutCapacity)}`,
          );
        }
        const commissionRate = agent.agentCategory === AgentCategory.B
          ? (agent.customCashOutRate ?? category.cashOutRate)
          : '0.00';
        const commissionAmount = agent.agentCategory === AgentCategory.B
          ? calculateDailyCommission(amount, commissionRate)
          : '0.00';
        const transactionCode = this.generateTransactionCode();
        const txRepo = manager.getRepository(MfsTransaction);
        const tx = await txRepo.save(txRepo.create({
          transactionCode,
          agentId,
          categoryId: category.id,
          categoryTierSnapshot: category.categoryTier,
          paymentChannelId: null,
          paymentMethodId: null,
          channelCode: 'ADMIN',
          transactionType: MfsTransactionType.CASH_OUT,
          amount: formatMoney(amount),
          externalReferenceId: transactionCode,
          customerReference: null,
          senderAccountNumber: null,
          paymentScreenshotUrl: null,
          performedById: actor.id,
          requiresAgentAcknowledgement: true,
          agentAcknowledgedAt: null,
          cycleNumber: await this.allocateCycleNumber(manager, agentId, MfsTransactionType.CASH_OUT),
          transactionDate: now,
          verificationStatus: MfsVerificationStatus.VERIFIED,
          status: MfsTransactionStatus.COMPLETED,
          commissionRate: formatMoney(commissionRate),
          commissionAmount,
          commissionGenerated: agent.agentCategory === AgentCategory.B && toDecimal(commissionAmount).gt(0),
          verifiedById: actor.id,
          verifiedAt: now,
          notes: dto.notes?.trim() ?? null,
          rejectionReason: null,
          balanceBefore: null,
          balanceAfter: null,
          idempotencyKey,
        }));

        await this.applyBalanceChange(manager, tx, 'ADMIN_CASH_OUT', amount.negated(), new Decimal(0), `Admin cash-out ${tx.transactionCode}`);
        if (agent.agentCategory === AgentCategory.B && toDecimal(commissionAmount).gt(0)) await this.creditTransactionCommission(manager, tx);
        await this.createAgentNotification(
          manager,
          tx,
          'ADMIN_BALANCE_ACK_REQUIRED',
          'Admin cash-out to acknowledge',
          `Admin cash-out of ৳${tx.amount} is already reflected in your balance. Please acknowledge this operation.`,
        );
        await this.recordAdminFinancialAudit(manager, actor, tx, 'AGENT_CASH_OUT_PROCESSED', `Admin performed Category ${agent.agentCategory} cash-out ${tx.transactionCode} for agent #${agentId}`, meta);
        return tx;
      });
      return result;
    } catch (error) {
      const databaseError = error as { code?: string };
      if (databaseError.code === '23505') {
        const duplicate = await this.txRepo.findOne({ where: { idempotencyKey } });
        if (duplicate?.agentId === agentId && duplicate.performedById === actor.id && duplicate.transactionType === MfsTransactionType.CASH_OUT && duplicate.categoryId === dto.categoryId && duplicate.amount === formatMoney(dto.amount)) return duplicate;
        throw new ConflictException('Duplicate cash-out operation detected');
      }
      throw error;
    }
  }

  async performAdminCashIn(
    actor: AuthenticatedUser,
    agentId: number,
    dto: CreateAdminCashInDto,
    meta: RequestMeta,
    now: Date = new Date(),
  ) {
    const idempotencyKey = dto.idempotencyKey.trim();
    const existing = await this.txRepo.findOne({ where: { idempotencyKey } });
    if (existing) {
      if (existing.agentId === agentId && existing.transactionType === MfsTransactionType.CASH_IN && existing.performedById === actor.id && existing.categoryId === dto.categoryId && existing.amount === formatMoney(dto.amount)) return existing;
      throw new ConflictException('Idempotency key has already been used for another operation');
    }

    try {
      return await this.dataSource.transaction(async (manager) => {
        const agent = await manager.getRepository(User).createQueryBuilder('user')
          .innerJoinAndSelect('user.role', 'role')
          .where('user.id = :agentId', { agentId })
          .andWhere('user.status = :status', { status: UserStatus.ACTIVE })
          .setLock('pessimistic_write')
          .getOne();
        if (!agent || ![RoleName.AGENT, RoleName.STAR].includes(agent.role.name as RoleName)) {
          throw new NotFoundException('Active agent not found');
        }

        const category = await manager.getRepository(InvestmentPlan).findOne({
          where: { id: dto.categoryId, status: PlanStatus.ACTIVE, deletedAt: IsNull() },
        });
        if (!category) throw new BadRequestException('Selected category is not published');
        this.assertAgentCategory(agent, category);
        const amount = toDecimal(dto.amount);

        const securityDepositLimit =
          agent.securityDepositApprovedAt && agent.securityDepositAmount
            ? toDecimal(agent.securityDepositAmount)
            : new Decimal(0);
        const heldAdminCashIn = await this.getAdminCashOperationHeldBalance(
          manager,
          agentId,
        );
        if (!agent.securityDepositApprovedAt || securityDepositLimit.lte(0)) {
          throw new BadRequestException(
            'Agent must have an approved security deposit before receiving a Cash-in.',
          );
        }
        const maximumCashIn = Decimal.max(
          0,
          securityDepositLimit.minus(heldAdminCashIn),
        );
        if (amount.gt(maximumCashIn)) {
          throw new BadRequestException(
            `Amount exceeds the agent's remaining security-deposit Cash-in limit of ৳${formatMoney(maximumCashIn)}.`,
          );
        }

        const commissionRate = agent.agentCategory === AgentCategory.B
          ? (agent.customCashInRate ?? category.cashInRate)
          : '0.00';
        const commissionAmount = agent.agentCategory === AgentCategory.B
          ? calculateDailyCommission(amount, commissionRate)
          : '0.00';

        const transactionCode = this.generateTransactionCode();
        const txRepo = manager.getRepository(MfsTransaction);
        const tx = await txRepo.save(txRepo.create({
          transactionCode,
          agentId,
          categoryId: category.id,
          categoryTierSnapshot: category.categoryTier,
          paymentChannelId: null,
          paymentMethodId: null,
          channelCode: 'ADMIN',
          transactionType: MfsTransactionType.CASH_IN,
          amount: formatMoney(amount),
          externalReferenceId: transactionCode,
          customerReference: null,
          senderAccountNumber: null,
          paymentScreenshotUrl: null,
          performedById: actor.id,
          requiresAgentAcknowledgement: true,
          agentAcknowledgedAt: null,
          cycleNumber: await this.allocateCycleNumber(manager, agentId, MfsTransactionType.CASH_IN),
          transactionDate: now,
          verificationStatus: MfsVerificationStatus.VERIFIED,
          status: MfsTransactionStatus.COMPLETED,
          commissionRate: formatMoney(commissionRate),
          commissionAmount,
          commissionGenerated: agent.agentCategory === AgentCategory.B && toDecimal(commissionAmount).gt(0),
          verifiedById: actor.id,
          verifiedAt: now,
          notes: dto.notes?.trim() ?? null,
          rejectionReason: null,
          balanceBefore: null,
          balanceAfter: null,
          idempotencyKey,
        }));

        await this.lockAgentBalance(manager, agentId);
        await this.applyBalanceChange(manager, tx, 'ADMIN_CASH_IN', amount, new Decimal(0), `Admin cash-in ${tx.transactionCode}`);
        if (agent.agentCategory === AgentCategory.B && toDecimal(commissionAmount).gt(0)) await this.creditTransactionCommission(manager, tx);
        await this.createAgentNotification(
          manager,
          tx,
          'ADMIN_BALANCE_ACK_REQUIRED',
          'Admin cash-in to acknowledge',
          `Admin cash-in of ৳${tx.amount} is already reflected in your balance. Please acknowledge this operation.`,
        );
        await this.recordAdminFinancialAudit(manager, actor, tx, 'AGENT_CASH_IN_PROCESSED', `Admin performed Category ${agent.agentCategory} Cash-in ${tx.transactionCode} for agent #${agentId}`, meta);
        return tx;
      });
    } catch (error) {
      const databaseError = error as { code?: string };
      if (databaseError.code === '23505') {
        const duplicate = await this.txRepo.findOne({ where: { idempotencyKey } });
        if (duplicate?.agentId === agentId && duplicate.performedById === actor.id && duplicate.transactionType === MfsTransactionType.CASH_IN && duplicate.amount === formatMoney(dto.amount)) return duplicate;
        throw new ConflictException('Duplicate Cash-in operation detected');
      }
      throw error;
    }
  }

  async listMyAdminBalanceOperations(agentId: number) {
    return this.txRepo.find({
      where: { agentId, requiresAgentAcknowledgement: true, agentAcknowledgedAt: IsNull() },
      relations: ['category'],
      order: { createdAt: 'DESC', id: 'DESC' },
      take: 100,
    });
  }

  async acknowledgeAdminBalanceOperation(actor: AuthenticatedUser, transactionId: number, meta: RequestMeta, now = new Date()) {
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(MfsTransaction);
      const tx = await repo.createQueryBuilder('tx')
        .setLock('pessimistic_write')
        .where('tx.id = :transactionId', { transactionId })
        .andWhere('tx.agentId = :agentId', { agentId: actor.id })
        .getOne();
      if (!tx) throw new NotFoundException('Admin balance operation not found');
      if (!tx.requiresAgentAcknowledgement) throw new ConflictException('This operation does not require acknowledgement');
      if (tx.agentAcknowledgedAt) return tx;

      tx.agentAcknowledgedAt = now;
      const saved = await repo.save(tx);
      const notifications = manager.getRepository(AgentNotification);
      const notification = await notifications.findOne({ where: { mfsTransactionId: tx.id, notificationType: 'ADMIN_BALANCE_ACK_REQUIRED' } });
      if (notification) {
        notification.isRead = true;
        await notifications.save(notification);
      }
      const auditLogs = manager.getRepository(AuditLog);
      await auditLogs.save(auditLogs.create({
        actorUserId: actor.id,
        targetUserId: actor.id,
        action: 'ADMIN_BALANCE_OPERATION_ACKNOWLEDGED',
        module: 'agent_balance_cycle',
        description: `Acknowledged admin ${tx.transactionType} ${tx.transactionCode}`,
        oldValues: null,
        newValues: { transactionId: tx.id, transactionCode: tx.transactionCode, amount: tx.amount, balanceAfter: tx.balanceAfter },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      }));
      return saved;
    });
  }

  async getAdminAgentBalanceSummary(agentId: number, now: Date = new Date()) {
    const agent = await this.dataSource.getRepository(User).findOne({ where: { id: agentId }, relations: ['role'] });
    if (!agent || ![RoleName.AGENT, RoleName.STAR].includes(agent.role?.name as RoleName)) throw new NotFoundException('Agent not found');
    const [
      balance,
      cashflow,
      statusCounts,
      commissions,
      dailyCommissions,
      heldAdminCashIn,
      pendingAdminCashIn,
      pendingAdminCashOut,
    ] = await Promise.all([
      this.dataSource.getRepository(AgentBalance).findOne({ where: { agentId } }),
      this.txRepo.createQueryBuilder('tx')
        .select('COALESCE(SUM(CASE WHEN tx.transactionType = :cashIn THEN tx.amount ELSE 0 END), 0)', 'cashIn')
        .addSelect('COALESCE(SUM(CASE WHEN tx.transactionType = :cashOut THEN tx.amount ELSE 0 END), 0)', 'cashOut')
        .where('tx.agentId = :agentId', { agentId })
        .andWhere('tx.status = :completed', { completed: MfsTransactionStatus.COMPLETED })
        .andWhere("tx.transactionCode NOT LIKE 'SD-%'")
        .andWhere("tx.transactionCode NOT LIKE 'SDR-%'")
        .setParameters({ cashIn: MfsTransactionType.CASH_IN, cashOut: MfsTransactionType.CASH_OUT })
        .getRawOne<{ cashIn: string; cashOut: string }>(),
      this.txRepo.createQueryBuilder('tx')
        .select('COUNT(tx.id)', 'total')
        .addSelect('COUNT(tx.id) FILTER (WHERE tx.status = :completed)', 'completed')
        .addSelect('COUNT(tx.id) FILTER (WHERE tx.status IN (:...pendingStatuses))', 'pending')
        .addSelect('COUNT(tx.id) FILTER (WHERE tx.status IN (:...rejectedStatuses))', 'rejected')
        .where('tx.agentId = :agentId', { agentId })
        .andWhere("tx.transactionCode NOT LIKE 'SD-%'")
        .andWhere("tx.transactionCode NOT LIKE 'SDR-%'")
        .setParameters({
          completed: MfsTransactionStatus.COMPLETED,
          pendingStatuses: [MfsTransactionStatus.PENDING, MfsTransactionStatus.PROCESSING],
          rejectedStatuses: [MfsTransactionStatus.REJECTED, MfsTransactionStatus.FAILED],
        })
        .getRawOne<{ total: string; completed: string; pending: string; rejected: string }>(),
      this.txCommRepo.createQueryBuilder('commission')
        .select('COALESCE(SUM(commission.commissionAmount), 0)', 'total')
        .addSelect('COALESCE(SUM(CASE WHEN commission.transactionType = :cashIn THEN commission.commissionAmount ELSE 0 END), 0)', 'cashInCommission')
        .addSelect('COALESCE(SUM(CASE WHEN commission.transactionType = :cashOut THEN commission.commissionAmount ELSE 0 END), 0)', 'cashOutCommission')
        .where('commission.agentId = :agentId', { agentId })
        .andWhere('commission.status != :reversed', { reversed: CommissionStatus.REVERSED })
        .setParameters({ cashIn: MfsTransactionType.CASH_IN, cashOut: MfsTransactionType.CASH_OUT })
        .getRawOne<{ total: string; cashInCommission: string; cashOutCommission: string }>(),
      this.dataSource.getRepository(Commission).createQueryBuilder('commission')
        .select('COALESCE(SUM(commission.commissionAmount), 0)', 'total')
        .where('commission.agentId = :agentId', { agentId })
        .andWhere('commission.status != :reversed', { reversed: CommissionStatus.REVERSED })
        .getRawOne<{ total: string }>(),
      this.getAdminCashOperationHeldBalance(this.dataSource.manager, agentId),
      this.getPendingAdminCashOperationAmount(this.dataSource.manager, agentId, MfsTransactionType.CASH_IN, now),
      this.getPendingAdminCashOperationAmount(this.dataSource.manager, agentId, MfsTransactionType.CASH_OUT, now),
    ]);
    const availableBalance = toDecimal(balance?.balance ?? 0);
    const securityDepositLimit =
      agent.securityDepositApprovedAt && agent.securityDepositAmount
        ? toDecimal(agent.securityDepositAmount)
        : new Decimal(0);
    const securityDepositApproved = Boolean(
      agent.securityDepositApprovedAt && securityDepositLimit.gt(0),
    );
    const cashInLimit = securityDepositApproved
      ? Decimal.max(0, securityDepositLimit.minus(heldAdminCashIn).minus(pendingAdminCashIn))
      : new Decimal(0);
    const cashOutLimit = Decimal.max(
      0,
      Decimal.min(availableBalance, heldAdminCashIn).minus(pendingAdminCashOut),
    );
    return {
      agent: {
        id: agent.id,
        fullName: agent.fullName,
        email: agent.email,
        phone: agent.phone,
        profileImage: agent.profileImage,
        address: agent.address,
        businessName: agent.businessName,
        status: agent.status,
        agentCategory: agent.agentCategory,
        registeredAt: agent.createdAt,
      },
      balance: formatMoney(availableBalance),
      securityDepositAmount: formatMoney(securityDepositLimit),
      securityDepositApproved,
      heldAdminCashIn: formatMoney(heldAdminCashIn),
      cashInLimit: formatMoney(cashInLimit),
      cashOutLimit: formatMoney(cashOutLimit),
      reservedBalance: balance?.reservedBalance ?? '0.00',
      totalCashIn: formatMoney(cashflow?.cashIn ?? 0),
      totalCashOut: formatMoney(cashflow?.cashOut ?? 0),
      totalCommission: formatMoney(toDecimal(commissions?.total ?? 0).plus(toDecimal(dailyCommissions?.total ?? 0))),
      cashInCommission: formatMoney(commissions?.cashInCommission ?? 0),
      cashOutCommission: formatMoney(commissions?.cashOutCommission ?? 0),
      transactionCount: Number(statusCounts?.total ?? 0),
      completedCount: Number(statusCounts?.completed ?? 0),
      pendingCount: Number(statusCounts?.pending ?? 0),
      rejectedCount: Number(statusCounts?.rejected ?? 0),
    };
  }

  async listAdminCashOperationAgents(now: Date = new Date()) {
    const agents = await this.dataSource
      .getRepository(User)
      .createQueryBuilder('agent')
      .innerJoin('agent.role', 'role')
      .where('agent.deletedAt IS NULL')
      .andWhere('role.name IN (:...roles)', {
        roles: [RoleName.AGENT, RoleName.STAR],
      })
      .select([
        'agent.id',
        'agent.fullName',
        'agent.email',
        'agent.phone',
        'agent.businessName',
        'agent.address',
        'agent.nidNumber',
        'agent.status',
        'agent.agentCategory',
        'agent.agentCategoryId',
        'agent.securityDepositAmount',
        'agent.securityDepositApprovedAt',
        'agent.profileImage',
      ])
      .orderBy('agent.fullName', 'ASC')
      .addOrderBy('agent.id', 'ASC')
      .getMany();

    if (agents.length === 0) return [];

    const agentIds = agents.map((agent) => agent.id);

    const [
      balances,
      paymentAccounts,
      completedAdminTxRows,
      pendingAdminTxRows,
    ] = await Promise.all([
      this.dataSource.getRepository(AgentBalance).find({
        where: { agentId: In(agentIds) },
      }),
      this.dataSource.getRepository(AgentPaymentAccount).find({
        where: {
          agentId: In(agentIds),
          isActive: true,
          deletedAt: IsNull(),
        },
        order: { id: 'ASC' },
      }),
      this.txRepo
        .createQueryBuilder('tx')
        .select('tx.agentId', 'agentId')
        .addSelect('tx.transactionType', 'transactionType')
        .addSelect('COALESCE(SUM(tx.amount), 0)', 'total')
        .where('tx.agentId IN (:...agentIds)', { agentIds })
        .andWhere(
          '(tx.isAdminCashOperationRequest = true OR (tx.paymentMethodId IS NULL AND tx.performedById IS NOT NULL))',
        )
        .andWhere("tx.transactionCode NOT LIKE 'SD-%'")
        .andWhere("tx.transactionCode NOT LIKE 'SDR-%'")
        .andWhere('tx.status = :completed', {
          completed: MfsTransactionStatus.COMPLETED,
        })
        .groupBy('tx.agentId')
        .addGroupBy('tx.transactionType')
        .getRawMany<{
          agentId: string;
          transactionType: MfsTransactionType;
          total: string;
        }>(),
      this.txRepo
        .createQueryBuilder('tx')
        .select('tx.agentId', 'agentId')
        .addSelect('tx.transactionType', 'transactionType')
        .addSelect('COALESCE(SUM(tx.amount), 0)', 'total')
        .where('tx.agentId IN (:...agentIds)', { agentIds })
        .andWhere('tx.isAdminCashOperationRequest = true')
        .andWhere('tx.status IN (:...pendingStatuses)', {
          pendingStatuses: [
            MfsTransactionStatus.PENDING,
            MfsTransactionStatus.PROCESSING,
          ],
        })
        .andWhere('(tx.deadlineAt > :now OR tx.proofSubmittedAt IS NOT NULL)', {
          now,
        })
        .groupBy('tx.agentId')
        .addGroupBy('tx.transactionType')
        .getRawMany<{
          agentId: string;
          transactionType: MfsTransactionType;
          total: string;
        }>(),
    ]);

    const balanceByAgent = new Map<number, Decimal>();
    for (const balance of balances) {
      balanceByAgent.set(balance.agentId, toDecimal(balance.balance));
    }

    const completedTotalsByAgent = new Map<
      number,
      { cashIn: Decimal; cashOut: Decimal }
    >();
    for (const row of completedAdminTxRows) {
      const id = Number(row.agentId);
      let entry = completedTotalsByAgent.get(id);
      if (!entry) {
        entry = { cashIn: new Decimal(0), cashOut: new Decimal(0) };
        completedTotalsByAgent.set(id, entry);
      }
      if (row.transactionType === MfsTransactionType.CASH_IN) {
        entry.cashIn = toDecimal(row.total ?? 0);
      } else if (row.transactionType === MfsTransactionType.CASH_OUT) {
        entry.cashOut = toDecimal(row.total ?? 0);
      }
    }

    const pendingTotalsByAgent = new Map<
      number,
      { cashIn: Decimal; cashOut: Decimal }
    >();
    for (const row of pendingAdminTxRows) {
      const id = Number(row.agentId);
      let entry = pendingTotalsByAgent.get(id);
      if (!entry) {
        entry = { cashIn: new Decimal(0), cashOut: new Decimal(0) };
        pendingTotalsByAgent.set(id, entry);
      }
      if (row.transactionType === MfsTransactionType.CASH_IN) {
        entry.cashIn = toDecimal(row.total ?? 0);
      } else if (row.transactionType === MfsTransactionType.CASH_OUT) {
        entry.cashOut = toDecimal(row.total ?? 0);
      }
    }

    const paymentMethodsByAgent = new Map<
      number,
      Array<{
        id: number;
        methodType: string;
        name: string;
        accountNumber: string;
        accountHolderName: string;
        isActive: boolean;
      }>
    >();
    for (const account of paymentAccounts) {
      const name =
        account.methodType === 'BANK'
          ? (account.bankName?.trim() || 'Bank')
          : (account.providerName?.trim() || 'Mobile Banking');
      const entry = {
        id: account.id,
        methodType: account.methodType,
        name,
        accountNumber: account.accountNumber,
        accountHolderName: account.accountHolderName,
        isActive: account.isActive,
      };
      const list = paymentMethodsByAgent.get(account.agentId);
      if (list) {
        list.push(entry);
      } else {
        paymentMethodsByAgent.set(account.agentId, [entry]);
      }
    }

    return agents.map((agent) => {
      const availableBalance = balanceByAgent.get(agent.id) ?? new Decimal(0);
      const securityDepositLimit =
        agent.securityDepositApprovedAt && agent.securityDepositAmount
          ? toDecimal(agent.securityDepositAmount)
          : new Decimal(0);
      const completed = completedTotalsByAgent.get(agent.id);
      const pending = pendingTotalsByAgent.get(agent.id);
      const heldAdminCashIn = Decimal.max(
        0,
        (completed?.cashIn ?? new Decimal(0)).minus(
          completed?.cashOut ?? new Decimal(0),
        ),
      );
      const pendingCashIn = pending?.cashIn ?? new Decimal(0);
      const pendingCashOut = pending?.cashOut ?? new Decimal(0);

      const cashInLimit = securityDepositLimit.gt(0)
        ? Decimal.max(
          0,
          securityDepositLimit.minus(heldAdminCashIn).minus(pendingCashIn),
        )
        : new Decimal(0);
      const cashOutLimit = Decimal.max(
        0,
        Decimal.min(availableBalance, heldAdminCashIn).minus(pendingCashOut),
      );

      return {
        id: agent.id,
        fullName: agent.fullName,
        email: agent.email,
        phone: agent.phone,
        businessName: agent.businessName,
        address: agent.address,
        nidNumber: agent.nidNumber,
        status: agent.status,
        agentCategory: agent.agentCategory,
        profileImage: agent.profileImage,
        availableBalance: formatMoney(availableBalance),
        cashInLimit: formatMoney(cashInLimit),
        cashOutLimit: formatMoney(cashOutLimit),
        paymentMethods: paymentMethodsByAgent.get(agent.id) ?? [],
      };
    });
  }

  async searchAdminCashOperationAgents(search: string) {
    const term = search.trim();
    if (term.length < 2) return [];

    return this.dataSource
      .getRepository(User)
      .createQueryBuilder('agent')
      .innerJoin('agent.role', 'role')
      .leftJoin(
        AgentPaymentAccount,
        'paymentAccount',
        'paymentAccount.agentId = agent.id AND paymentAccount.deletedAt IS NULL',
      )
      .where('role.name IN (:...roles)', {
        roles: [RoleName.AGENT, RoleName.STAR],
      })
      .andWhere(
        '(agent.fullName ILIKE :term OR agent.email ILIKE :term OR agent.phone ILIKE :term OR paymentAccount.accountNumber ILIKE :term OR paymentAccount.accountHolderName ILIKE :term)',
        { term: `%${term}%` },
      )
      .select([
        'agent.id',
        'agent.fullName',
        'agent.email',
        'agent.phone',
        'agent.status',
        'agent.agentCategory',
        'agent.profileImage',
      ])
      .distinct(true)
      .orderBy('agent.fullName', 'ASC')
      .take(30)
      .getMany();
  }

  private isStaffChatActor(actor: AuthenticatedUser): boolean {
    return (
      actor.roleName === RoleName.ADMIN ||
      (actor.roleName === RoleName.EMPLOYEE &&
        actor.permissions.includes('mfs_transactions.manage'))
    );
  }

  async getAccessibleTransaction(actor: AuthenticatedUser, transactionId: number) {
    const transaction = await this.txRepo.findOne({ where: { id: transactionId } });
    if (!transaction || (!this.isStaffChatActor(actor) && transaction.agentId !== actor.id)) {
      throw new NotFoundException('Transaction not found');
    }
    return transaction;
  }

  async listTransactionMessages(actor: AuthenticatedUser, transactionId: number) {
    await this.getAccessibleTransaction(actor, transactionId);
    const repo = this.dataSource.getRepository(MfsTransactionMessage);
    await repo.update(
      { transactionId, senderRole: Not(actor.roleName), readAt: IsNull() },
      { readAt: new Date() },
    );
    const messages = await repo.find({
      where: { transactionId },
      order: { createdAt: 'ASC', id: 'ASC' },
      take: 100,
    });
    const isStaff = this.isStaffChatActor(actor);
    return messages.map(({ attachmentData: _attachmentData, ...message }) => ({
      ...message,
      attachmentUrl: message.attachmentMimeType
        ? `/api/v1/${isStaff ? 'admin' : 'agent'}/mfs/transactions/${transactionId}/messages/${message.id}/attachment`
        : null,
    }));
  }

  async sendTransactionMessage(
    actor: AuthenticatedUser,
    transactionId: number,
    dto: CreateMfsTransactionMessageDto,
    file?: TransactionMessageFile,
  ) {
    const content = dto.content?.trim() ?? '';
    if (!content && !file) {
      throw new BadRequestException('Enter a message or attach an image.');
    }
    if (file && !this.isValidTransactionMessageImage(file)) {
      throw new BadRequestException('Attachment must be a valid PNG, JPG, or WEBP image.');
    }

    return this.dataSource.transaction(async (manager) => {
      const transaction = await this.getAccessibleTransaction(actor, transactionId);
      const messageRepo = manager.getRepository(MfsTransactionMessage);
      const message = await messageRepo.save(messageRepo.create({
        transactionId,
        senderId: actor.id,
        senderName: actor.fullName,
        senderRole: actor.roleName,
        content: content || null,
        attachmentData: file?.buffer ?? null,
        attachmentMimeType: file?.mimetype ?? null,
        attachmentFileName: file ? basename(file.originalname).replace(/[^\w.-]/g, '_').slice(0, 255) : null,
        readAt: null,
      }));

      const isStaff = this.isStaffChatActor(actor);
      if (isStaff) {
        const notificationRepo = manager.getRepository(AgentNotification);
        const notification = await notificationRepo.findOne({
          where: { mfsTransactionId: transactionId, notificationType: 'TRANSACTION_CHAT' },
        });
        const preview = content || 'An image was attached to your transaction conversation.';
        const notificationData = {
          agentId: transaction.agentId,
          mfsTransactionId: transactionId,
          notificationType: 'TRANSACTION_CHAT',
          title: 'New transaction message',
          message: `${transaction.transactionCode}: ${preview.slice(0, 300)}`,
          isRead: false,
        };
        if (notification) {
          Object.assign(notification, notificationData);
          await notificationRepo.save(notification);
        } else {
          await notificationRepo.save(notificationRepo.create(notificationData));
        }
      }

      return {
        ...message,
        attachmentData: undefined,
        attachmentUrl: file
          ? `/api/v1/${isStaff ? 'admin' : 'agent'}/mfs/transactions/${transactionId}/messages/${message.id}/attachment`
          : null,
      };
    });
  }

  async getTransactionMessageAttachment(
    actor: AuthenticatedUser,
    transactionId: number,
    messageId: number,
  ) {
    await this.getAccessibleTransaction(actor, transactionId);
    const message = await this.dataSource
      .getRepository(MfsTransactionMessage)
      .createQueryBuilder('message')
      .addSelect('message.attachmentData')
      .where('message.id = :messageId', { messageId })
      .andWhere('message.transactionId = :transactionId', { transactionId })
      .getOne();
    if (!message?.attachmentData || !message.attachmentMimeType) {
      throw new NotFoundException('Transaction attachment not found');
    }
    return {
      buffer: message.attachmentData,
      mimeType: message.attachmentMimeType,
      fileName: message.attachmentFileName ?? 'transaction-attachment',
    };
  }

  private isValidTransactionMessageImage(file: TransactionMessageFile) {
    return isValidTransactionMessageImage(file);
  }

  async getAgentNotifications(agentId: number, limit = 50) {
    return fetchAgentNotifications(this.dataSource, agentId, limit);
  }

  async getAgentNotificationHistory(agentId: number, page = 1, limit = 20, search?: string) {
    return fetchAgentNotificationHistory(this.dataSource, agentId, page, limit, search);
  }

  async markAgentNotificationRead(agentId: number, notificationId: number) {
    return markAgentNotificationAsRead(this.dataSource, agentId, notificationId);
  }

  async markAllAgentNotificationsRead(agentId: number) {
    const result = await this.dataSource
      .getRepository(AgentNotification)
      .update({ agentId, isRead: false }, { isRead: true });
    return { markedCount: result.affected ?? 0 };
  }

  async getAdminAgentCycleHistory(agentId: number, options: {
    categoryId?: number;
    transactionType?: MfsTransactionType;
    status?: MfsTransactionStatus;
    dateFrom?: string;
    dateTo?: string;
    paymentMethodId?: number;
    search?: string;
    page?: number;
    limit?: number;
  }) {
    await this.getAdminAgentBalanceSummary(agentId);
    const result = await this.listTransactions({ ...options, agentId });
    const cycles = new Map<number, MfsTransaction[]>();
    for (const tx of result.items) {
      if (tx.cycleNumber <= 0) continue;
      const cycle = cycles.get(tx.cycleNumber) ?? [];
      cycle.push(tx);
      cycles.set(tx.cycleNumber, cycle);
    }
    return {
      ...result,
      cycles: Array.from(cycles.entries())
        .sort(([left], [right]) => right - left)
        .map(([cycleNumber, items]) => ({ cycleNumber, transactions: items })),
    };
  }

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

  private async getAdminCashOperationDailyRemaining(
    manager: import('typeorm').EntityManager,
    agentId: number,
    transactionType: MfsTransactionType,
    now: Date,
    excludeTransactionId?: number,
  ): Promise<Decimal | null> {
    const settings = manager.getRepository(MfsCommissionSetting);
    const setting =
      (await settings.findOne({ where: { agentId } })) ??
      (await settings.findOne({ where: { agentId: IsNull() } }));
    if (!setting?.isActive) return null;

    const qb = manager.getRepository(MfsTransaction)
      .createQueryBuilder('tx')
      .where('tx.agentId = :agentId', { agentId })
      .andWhere('tx.status IN (:...statuses)', {
        statuses: [MfsTransactionStatus.PENDING, MfsTransactionStatus.PROCESSING, MfsTransactionStatus.COMPLETED],
      })
      .andWhere('tx.transactionDate >= :windowStart', {
        windowStart: getWindowStart(setting.resetPolicy, now),
      })
      .andWhere("tx.transactionCode NOT LIKE 'SD-%'")
      .andWhere("tx.transactionCode NOT LIKE 'SDR-%'")
      .andWhere('(tx.isAdminCashOperationRequest = false OR tx.status = :completed OR tx.deadlineAt > :now OR tx.proofSubmittedAt IS NOT NULL)', {
        completed: MfsTransactionStatus.COMPLETED,
        now,
      });
    if (excludeTransactionId !== undefined) {
      qb.andWhere('tx.id != :excludeTransactionId', { excludeTransactionId });
    }

    const recent = await qb.getMany();
    const cashInUsed = recent
      .filter((tx) => tx.transactionType === MfsTransactionType.CASH_IN)
      .reduce((sum, tx) => sum.plus(toDecimal(tx.amount)), new Decimal(0));
    const cashOutUsed = recent
      .filter((tx) => tx.transactionType === MfsTransactionType.CASH_OUT)
      .reduce((sum, tx) => sum.plus(toDecimal(tx.amount)), new Decimal(0));

    if (setting.limitMode === MfsLimitMode.SEPARATE) {
      const used = transactionType === MfsTransactionType.CASH_IN ? cashInUsed : cashOutUsed;
      const limit = toDecimal(
        transactionType === MfsTransactionType.CASH_IN
          ? setting.dailyCashInLimit ?? setting.dailyCombinedLimit
          : setting.dailyCashOutLimit ?? setting.dailyCombinedLimit,
      );
      return Decimal.max(0, limit.minus(used));
    }

    return Decimal.max(0, toDecimal(setting.dailyCombinedLimit).minus(cashInUsed).minus(cashOutUsed));
  }

  private async getPendingAdminCashOperationAmount(
    manager: import('typeorm').EntityManager,
    agentId: number,
    transactionType: MfsTransactionType,
    now: Date,
    excludeTransactionId?: number,
  ): Promise<Decimal> {
    const qb = manager.getRepository(MfsTransaction)
      .createQueryBuilder('tx')
      .where('tx.agentId = :agentId', { agentId })
      .andWhere('tx.isAdminCashOperationRequest = true')
      .andWhere('tx.transactionType = :transactionType', { transactionType })
      .andWhere('tx.status IN (:...statuses)', {
        statuses: [MfsTransactionStatus.PENDING, MfsTransactionStatus.PROCESSING],
      })
      .andWhere('(tx.deadlineAt > :now OR tx.proofSubmittedAt IS NOT NULL)', { now });
    if (excludeTransactionId !== undefined) {
      qb.andWhere('tx.id != :excludeTransactionId', { excludeTransactionId });
    }
    const raw = await qb
      .select('COALESCE(SUM(tx.amount), 0)', 'total')
      .getRawOne<{ total: string }>();
    return toDecimal(raw?.total ?? 0);
  }

  private async getPendingCashInAmount(
    manager: import('typeorm').EntityManager,
    agentId: number,
    now: Date,
    excludeTransactionId?: number,
  ): Promise<Decimal> {
    const qb = manager.getRepository(MfsTransaction)
      .createQueryBuilder('tx')
      .where('tx.agentId = :agentId', { agentId })
      .andWhere('tx.transactionType = :transactionType', { transactionType: MfsTransactionType.CASH_IN })
      .andWhere('tx.status IN (:...statuses)', {
        statuses: [MfsTransactionStatus.PENDING, MfsTransactionStatus.PROCESSING],
      })
      .andWhere('(tx.isAdminCashOperationRequest = false OR tx.deadlineAt > :now OR tx.proofSubmittedAt IS NOT NULL)', { now });
    if (excludeTransactionId !== undefined) {
      qb.andWhere('tx.id != :excludeTransactionId', { excludeTransactionId });
    }
    const raw = await qb
      .select('COALESCE(SUM(tx.amount), 0)', 'total')
      .getRawOne<{ total: string }>();
    return toDecimal(raw?.total ?? 0);
  }

  private async getAdminCashOperationHeldBalance(
    manager: import('typeorm').EntityManager,
    agentId: number,
  ): Promise<Decimal> {
    const raw = await manager
      .getRepository(MfsTransaction)
      .createQueryBuilder('tx')
      .select(
        `COALESCE(SUM(CASE WHEN tx.transactionType = :cashIn THEN tx.amount ELSE 0 END), 0)`,
        'cashInTotal',
      )
      .addSelect(
        `COALESCE(SUM(CASE WHEN tx.transactionType = :cashOut THEN tx.amount ELSE 0 END), 0)`,
        'cashOutTotal',
      )
      .where('tx.agentId = :agentId', { agentId })
      .andWhere(
        '(tx.isAdminCashOperationRequest = true OR (tx.paymentMethodId IS NULL AND tx.performedById IS NOT NULL))',
      )
      .andWhere("tx.transactionCode NOT LIKE 'SD-%'")
      .andWhere("tx.transactionCode NOT LIKE 'SDR-%'")
      .andWhere('tx.status = :completed', {
        completed: MfsTransactionStatus.COMPLETED,
      })
      .setParameters({
        cashIn: MfsTransactionType.CASH_IN,
        cashOut: MfsTransactionType.CASH_OUT,
      })
      .getRawOne<{ cashInTotal: string; cashOutTotal: string }>();

    const cashInTotal = toDecimal(raw?.cashInTotal ?? 0);
    const cashOutTotal = toDecimal(raw?.cashOutTotal ?? 0);
    return Decimal.max(0, cashInTotal.minus(cashOutTotal));
  }

  async getAdminAgentCashOperationLimits(agentId: number, now = new Date()) {
    const user = await this.dataSource.getRepository(User).findOne({
      where: { id: agentId },
      relations: ['role'],
    });
    if (
      !user ||
      user.status !== UserStatus.ACTIVE ||
      ![RoleName.AGENT, RoleName.STAR].includes(user.role?.name as RoleName)
    ) {
      throw new NotFoundException('Active agent not found');
    }

    const category = user.agentCategoryId
      ? await this.dataSource.getRepository(InvestmentPlan).findOne({
        where: { id: user.agentCategoryId, status: PlanStatus.ACTIVE, deletedAt: IsNull() },
      })
      : null;
    if (!category) throw new BadRequestException('The agent does not have an active service category');
    this.assertAgentCategory(user, category);

    const manager = this.dataSource.manager;
    const account = await manager.getRepository(AgentBalance).findOne({ where: { agentId } });
    // Approved security deposits are already credited to AgentBalance.balance. Do not add them again.
    const availableBalance = toDecimal(account?.balance ?? 0);
    const securityDepositLimit =
      user.securityDepositApprovedAt && user.securityDepositAmount
        ? toDecimal(user.securityDepositAmount)
        : new Decimal(0);
    const securityDepositApproved = Boolean(
      user.securityDepositApprovedAt && securityDepositLimit.gt(0),
    );
    const [heldAdminCashIn, pendingCashIns, pendingCashOuts] = await Promise.all([
      this.getAdminCashOperationHeldBalance(manager, agentId),
      this.getPendingAdminCashOperationAmount(
        manager, agentId, MfsTransactionType.CASH_IN, now,
      ),
      this.getPendingAdminCashOperationAmount(
        manager, agentId, MfsTransactionType.CASH_OUT, now,
      ),
    ]);
    const maximumCashIn = securityDepositApproved
      ? Decimal.max(0, securityDepositLimit.minus(heldAdminCashIn).minus(pendingCashIns))
      : new Decimal(0);
    const maximumCashOut = Decimal.max(
      0,
      Decimal.min(availableBalance, heldAdminCashIn).minus(pendingCashOuts),
    );

    return {
      agent: {
        id: user.id,
        fullName: user.fullName,
        agentCategory: user.agentCategory,
      },
      category: {
        id: category.id,
        name: category.name,
        tier: category.categoryTier,
        minAmount: category.minAmount,
        maxAmount: category.maxAmount,
        dailyCommissionRate: user.agentCategory === AgentCategory.A
          ? (user.customDailyCommissionRate ?? category.dailyCommissionRate)
          : '0.00',
        cashInRate: user.agentCategory === AgentCategory.B
          ? (user.customCashInRate ?? category.cashInRate)
          : '0.00',
        cashOutRate: user.agentCategory === AgentCategory.B
          ? (user.customCashOutRate ?? category.cashOutRate)
          : '0.00',
      },
      securityDepositAmount: formatMoney(securityDepositLimit),
      securityDepositApproved,
      heldAdminCashIn: formatMoney(heldAdminCashIn),
      availableBalance: formatMoney(availableBalance),
      maximumCashInAmount: formatMoney(maximumCashIn),
      maximumCashOutAmount: formatMoney(maximumCashOut),
      dailyCashInRemaining: null,
      dailyCashOutRemaining: null,
    };
  }

  async createAdminCashOperationRequest(
    actor: AuthenticatedUser,
    agentId: number,
    dto: CreateAdminCashOperationRequestDto,
    meta: RequestMeta,
    file?: TransactionMessageFile,
    now = new Date(),
  ) {
    const manualMethodName = dto.paymentMethodName?.trim() || null;
    const destinationPaymentNumber = dto.destinationPaymentNumber?.trim() || '';
    const manualAccountHolder = dto.destinationAccountHolder?.trim() || null;
    const manualInstructions = dto.paymentInstructions?.trim() || null;
    if (!dto.paymentMethodId && !manualMethodName) {
      throw new BadRequestException('Enter a payment method name.');
    }
    if (!destinationPaymentNumber) {
      throw new BadRequestException('Enter a payment number.');
    }

    const isCashIn = dto.transactionType === MfsTransactionType.CASH_IN;
    if (isCashIn) {
      if (!file) {
        throw new BadRequestException('Upload a payment screenshot before sending Cash-in.');
      }
      if (!this.isValidTransactionMessageImage(file)) {
        throw new BadRequestException('Payment screenshot must be a valid PNG, JPG, or WEBP image.');
      }
    }

    const idempotencyKey = dto.idempotencyKey.trim();
    const existing = await this.txRepo.findOne({ where: { idempotencyKey } });
    if (existing) {
      if (
        existing.agentId === agentId &&
        existing.performedById === actor.id &&
        existing.isAdminCashOperationRequest &&
        existing.transactionType === dto.transactionType &&
        existing.categoryId === dto.categoryId &&
        (dto.paymentMethodId ? existing.paymentMethodId === dto.paymentMethodId : existing.destinationPaymentMethodName === manualMethodName) &&
        existing.amount === formatMoney(dto.amount)
      ) return existing;
      throw new ConflictException('Idempotency key has already been used for another operation');
    }

    try {
      const result = await this.dataSource.transaction(async (manager) => {
        const agent = await manager.getRepository(User).createQueryBuilder('user')
          .innerJoinAndSelect('user.role', 'role')
          .where('user.id = :agentId', { agentId })
          .andWhere('user.status = :status', { status: UserStatus.ACTIVE })
          .setLock('pessimistic_write')
          .getOne();
        if (!agent || ![RoleName.AGENT, RoleName.STAR].includes(agent.role.name as RoleName)) {
          throw new NotFoundException('Active agent not found');
        }

        const category = await manager.getRepository(InvestmentPlan).findOne({
          where: { id: dto.categoryId, status: PlanStatus.ACTIVE, deletedAt: IsNull() },
        });
        if (!category) throw new BadRequestException('Selected category is not published');
        this.assertAgentCategory(agent, category);
        const paymentMethod = dto.paymentMethodId
          ? await manager.getRepository(PaymentMethod).findOne({
            where: { id: dto.paymentMethodId, status: PlanStatus.ACTIVE, deletedAt: IsNull() },
          })
          : null;
        if (dto.paymentMethodId && !paymentMethod) {
          throw new BadRequestException('Selected payment method is not active');
        }
        const resolvedMethodName = manualMethodName ?? paymentMethod?.methodName ?? '';
        if (!resolvedMethodName) {
          throw new BadRequestException('Enter a payment method name.');
        }

        const amount = toDecimal(dto.amount);
        const balance = await this.lockAgentBalance(manager, agentId);
        const securityDepositLimit =
          agent.securityDepositApprovedAt && agent.securityDepositAmount
            ? toDecimal(agent.securityDepositAmount)
            : new Decimal(0);
        const heldAdminCashIn = await this.getAdminCashOperationHeldBalance(
          manager,
          agentId,
        );
        const pendingAmount = await this.getPendingAdminCashOperationAmount(
          manager, agentId, dto.transactionType, now,
        );

        if (isCashIn) {
          if (!agent.securityDepositApprovedAt || securityDepositLimit.lte(0)) {
            throw new BadRequestException(
              'Agent must have an approved security deposit before receiving a Cash-in.',
            );
          }
          const agentAccountRepo = manager.getRepository(AgentPaymentAccount);
          if (typeof agentAccountRepo?.find === 'function') {
            const activeAgentAccounts = await agentAccountRepo.find({
              where: {
                agentId,
                isActive: true,
                deletedAt: IsNull(),
              },
              order: { id: 'ASC' },
            });
            if (activeAgentAccounts.length === 0) {
              throw new BadRequestException(
                'Agent must add an active Bank or Mobile Banking payment account before receiving Cash-in.',
              );
            }
            const normalizedNumber = destinationPaymentNumber.trim().toLowerCase();
            const normalizedMethod = resolvedMethodName.trim().toLowerCase();
            const hasMatchingAccount = activeAgentAccounts.some((acc) => {
              const accNumber = acc.accountNumber.trim().toLowerCase();
              if (accNumber !== normalizedNumber) return false;
              const accProvider = (
                acc.methodType === 'BANK'
                  ? (acc.bankName?.trim() || 'Bank')
                  : (acc.providerName?.trim() || 'Mobile Banking')
              ).toLowerCase();
              return (
                accProvider === normalizedMethod ||
                (acc.methodType === 'BANK' && normalizedMethod === 'bank')
              );
            });
            if (!hasMatchingAccount) {
              throw new BadRequestException(
                'Cash-in payment method and account must match an active Bank or Mobile Banking account added by the agent.',
              );
            }
          }
          const maximumCashIn = Decimal.max(
            0,
            securityDepositLimit.minus(heldAdminCashIn).minus(pendingAmount),
          );
          if (amount.gt(maximumCashIn)) {
            throw new BadRequestException(
              `Amount exceeds the agent's remaining security-deposit Cash-in limit of ৳${formatMoney(maximumCashIn)}.`,
            );
          }
        } else {
          const maximumCashOut = Decimal.max(
            0,
            Decimal.min(toDecimal(balance.balance), heldAdminCashIn).minus(pendingAmount),
          );
          if (amount.gt(maximumCashOut)) {
            throw new BadRequestException(
              `Amount exceeds the current cash-out limit of ৳${formatMoney(maximumCashOut)}.`,
            );
          }
        }

        const rate = agent.agentCategory === AgentCategory.B
          ? isCashIn
            ? (agent.customCashInRate ?? category.cashInRate)
            : (agent.customCashOutRate ?? category.cashOutRate)
          : '0.00';
        const commissionAmount = agent.agentCategory === AgentCategory.B
          ? calculateDailyCommission(amount, rate)
          : '0.00';
        const transactionCode = this.generateTransactionCode();
        const txRepo = manager.getRepository(MfsTransaction);
        let tx = await txRepo.save(txRepo.create({
          transactionCode,
          agentId,
          categoryId: category.id,
          categoryTierSnapshot: category.categoryTier,
          paymentChannelId: null,
          paymentMethodId: paymentMethod?.id ?? null,
          channelCode: String(resolvedMethodName).toUpperCase().replace(/[^A-Z0-9_]/g, '_').slice(0, 30) || 'CUSTOM',
          transactionType: dto.transactionType,
          amount: formatMoney(amount),
          externalReferenceId: transactionCode,
          customerReference: null,
          senderAccountNumber: null,
          paymentScreenshotUrl: null,
          isAdminCashOperationRequest: true,
          destinationPaymentNumber,
          destinationPaymentMethodName: resolvedMethodName,
          destinationAccountHolder: manualAccountHolder,
          paymentInstructions: manualInstructions,
          commissionNote: dto.commissionNote?.trim() || null,
          deadlineAt: new Date(now.getTime() + dto.deadlineMinutes * 60_000),
          proofSubmittedAt: isCashIn ? now : null,
          proofMessageId: null,
          performedById: actor.id,
          requiresAgentAcknowledgement: isCashIn,
          agentAcknowledgedAt: null,
          cycleNumber: await this.allocateCycleNumber(manager, agentId, dto.transactionType),
          transactionDate: now,
          verificationStatus: MfsVerificationStatus.UNVERIFIED,
          status: MfsTransactionStatus.PENDING,
          commissionRate: formatMoney(rate),
          commissionAmount,
          commissionGenerated: false,
          verifiedById: null,
          verifiedAt: null,
          notes: dto.notes?.trim() || null,
          rejectionReason: null,
          balanceBefore: null,
          balanceAfter: null,
          idempotencyKey,
        }));

        const title = isCashIn
          ? 'New cash-in request'
          : 'New cash-out request';
        const chatSummaryLines = [
          `${isCashIn ? 'Cash-In Request' : 'Cash-Out Request'} (${tx.transactionCode})`,
          `Amount: ৳${tx.amount}`,
          `Payment Method: ${resolvedMethodName}`,
          `Payment Number: ${tx.destinationPaymentNumber}`,
          manualAccountHolder ? `Account Holder: ${manualAccountHolder}` : null,
          manualInstructions ? `Instructions: ${manualInstructions}` : null,
          tx.notes ? `Note: ${tx.notes}` : null,
        ].filter(Boolean).join('\n');
        const messageRepo = manager.getRepository(MfsTransactionMessage);
        const savedMessage = await messageRepo.save(messageRepo.create({
          transactionId: tx.id,
          senderId: actor.id,
          senderName: actor.fullName,
          senderRole: actor.roleName,
          content: chatSummaryLines,
          attachmentData: isCashIn && file ? file.buffer : null,
          attachmentMimeType: isCashIn && file ? file.mimetype : null,
          attachmentFileName: isCashIn && file
            ? basename(file.originalname).replace(/[^\w.-]/g, '_').slice(0, 255)
            : null,
          readAt: null,
        }));

        if (isCashIn) {
          tx.proofMessageId = savedMessage.id;
          tx.paymentScreenshotUrl = `/api/v1/admin/cash-operation-requests/${tx.id}/proof`;
          tx = await txRepo.save(tx);
        }

        await this.createAgentNotification(
          manager,
          tx,
          'ADMIN_CASH_OPERATION_REQUEST',
          title,
          isCashIn
            ? `Admin sent Cash-in of ৳${tx.amount} (${resolvedMethodName}: ${destinationPaymentNumber}) with payment screenshot. Review and confirm receipt to credit your balance.`
            : `Admin requested cash-out of ৳${tx.amount} (${resolvedMethodName}: ${destinationPaymentNumber}). Complete the payment and submit proof by ${tx.deadlineAt?.toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' })} (Dhaka time).`,
        );
        await this.recordAdminFinancialAudit(
          manager,
          actor,
          tx,
          'ADMIN_CASH_OPERATION_REQUESTED',
          isCashIn
            ? `Created admin cash-in request ${tx.transactionCode} for agent #${agentId} with screenshot (awaiting agent confirmation)`
            : `Created admin cash-out request ${tx.transactionCode} for agent #${agentId}`,
          meta,
        );
        return tx;
      });
      return result;
    } catch (error) {
      const databaseError = error as { code?: string };
      if (databaseError.code === '23505') {
        const duplicate = await this.txRepo.findOne({ where: { idempotencyKey } });
        if (duplicate?.agentId === agentId && duplicate?.performedById === actor.id && duplicate.isAdminCashOperationRequest) {
          return duplicate;
        }
        throw new ConflictException('Duplicate cash operation request detected');
      }
      throw error;
    }
  }

  async listMyAdminCashOperationRequests(agentId: number) {
    return this.txRepo.find({
      where: {
        agentId,
        isAdminCashOperationRequest: true,
        status: In([MfsTransactionStatus.PENDING, MfsTransactionStatus.PROCESSING]),
      },
      relations: ['category', 'paymentMethod'],
      order: { createdAt: 'DESC', id: 'DESC' },
      take: 10,
    });
  }

  async confirmAdminCashInRequest(
    actor: AuthenticatedUser,
    transactionId: number,
    meta: RequestMeta,
    now = new Date(),
  ) {
    return this.dataSource.transaction(async (manager) => {
      const txRepo = manager.getRepository(MfsTransaction);
      const tx = await txRepo.createQueryBuilder('tx')
        .setLock('pessimistic_write')
        .where('tx.id = :transactionId', { transactionId })
        .andWhere('tx.agentId = :agentId', { agentId: actor.id })
        .andWhere('tx.isAdminCashOperationRequest = true')
        .andWhere('tx.transactionType = :type', { type: MfsTransactionType.CASH_IN })
        .getOne();

      if (!tx) throw new NotFoundException('Cash-in request not found');
      if (tx.status === MfsTransactionStatus.COMPLETED) {
        return { transaction: tx, message: null };
      }
      if (![MfsTransactionStatus.PENDING, MfsTransactionStatus.PROCESSING].includes(tx.status)) {
        throw new ConflictException(`Cannot confirm Cash-in in ${tx.status} status`);
      }

      const agent = await manager.getRepository(User).createQueryBuilder('user')
        .innerJoinAndSelect('user.role', 'role')
        .where('user.id = :agentId', { agentId: actor.id })
        .setLock('pessimistic_write')
        .getOne();
      const category = tx.categoryId === null ? null : await manager.getRepository(InvestmentPlan).findOne({
        where: { id: tx.categoryId, status: PlanStatus.ACTIVE, deletedAt: IsNull() },
      });
      if (
        !agent ||
        agent.status !== UserStatus.ACTIVE ||
        ![RoleName.AGENT, RoleName.STAR].includes(agent.role.name as RoleName) ||
        !category
      ) {
        throw new BadRequestException('Your agent account or service category is not active');
      }
      this.assertAgentCategory(agent, category);

      await this.lockAgentBalance(manager, actor.id);
      const securityDepositLimit =
        agent.securityDepositApprovedAt && agent.securityDepositAmount
          ? toDecimal(agent.securityDepositAmount)
          : new Decimal(0);
      const heldAdminCashIn = await this.getAdminCashOperationHeldBalance(manager, actor.id);
      const pending = await this.getPendingAdminCashOperationAmount(
        manager,
        actor.id,
        MfsTransactionType.CASH_IN,
        now,
        tx.id,
      );
      const maximumCashIn = securityDepositLimit.gt(0)
        ? Decimal.max(0, securityDepositLimit.minus(heldAdminCashIn).minus(pending))
        : new Decimal(0);

      const amount = toDecimal(tx.amount);
      if (amount.gt(maximumCashIn)) {
        throw new ConflictException(
          `Agent limits changed. Current remaining security-deposit Cash-in limit is ৳${formatMoney(maximumCashIn)}.`,
        );
      }

      const shouldCreditCommission =
        agent.agentCategory === AgentCategory.B && toDecimal(tx.commissionAmount).gt(0);
      tx.status = MfsTransactionStatus.COMPLETED;
      tx.verificationStatus = MfsVerificationStatus.VERIFIED;
      tx.verifiedAt = now;
      tx.verifiedById = tx.performedById ?? actor.id;
      tx.agentAcknowledgedAt = now;
      tx.commissionGenerated = shouldCreditCommission;

      const savedTx = await txRepo.save(tx);
      await this.applyBalanceChange(
        manager,
        savedTx,
        'ADMIN_CASH_IN',
        amount,
        new Decimal(0),
        `Admin cash-in ${savedTx.transactionCode} confirmed by agent`,
      );
      if (shouldCreditCommission) {
        await this.creditTransactionCommission(manager, savedTx);
      }

      const messageRepo = manager.getRepository(MfsTransactionMessage);
      const savedMessage = await messageRepo.save(messageRepo.create({
        transactionId: savedTx.id,
        senderId: actor.id,
        senderName: actor.fullName,
        senderRole: actor.roleName,
        content: `Confirmed receipt of Admin Cash-in (${savedTx.transactionCode}) — ৳${savedTx.amount} credited.`,
        attachmentData: null,
        attachmentMimeType: null,
        attachmentFileName: null,
        readAt: null,
      }));

      await this.recordAdminFinancialAudit(
        manager,
        actor,
        savedTx,
        'ADMIN_CASH_IN_CONFIRMED',
        `Agent #${actor.id} confirmed admin cash-in ${savedTx.transactionCode} (৳${savedTx.amount})`,
        meta,
      );

      return {
        transaction: savedTx,
        message: {
          ...savedMessage,
          attachmentData: undefined,
          attachmentUrl: null,
        },
      };
    });
  }

  async submitAdminCashOperationProof(
    actor: AuthenticatedUser,
    transactionId: number,
    dto: SubmitAdminCashOperationProofDto,
    file: TransactionMessageFile | undefined,
    meta: RequestMeta,
    now = new Date(),
  ) {
    if (!file) throw new BadRequestException('Attach a payment screenshot before submitting proof.');
    if (!this.isValidTransactionMessageImage(file)) {
      throw new BadRequestException('Attachment must be a valid PNG, JPG, or WEBP image.');
    }

    return this.dataSource.transaction(async (manager) => {
      const txRepo = manager.getRepository(MfsTransaction);
      const tx = await txRepo.createQueryBuilder('tx')
        .setLock('pessimistic_write')
        .where('tx.id = :transactionId', { transactionId })
        .andWhere('tx.agentId = :agentId', { agentId: actor.id })
        .andWhere('tx.isAdminCashOperationRequest = true')
        .getOne();
      if (!tx) throw new NotFoundException('Cash operation request not found');
      if (tx.status !== MfsTransactionStatus.PENDING || tx.proofSubmittedAt) {
        throw new ConflictException('This request is no longer waiting for payment proof.');
      }
      if (!tx.deadlineAt || tx.deadlineAt.getTime() <= now.getTime()) {
        throw new BadRequestException('The payment deadline has passed. Contact the administrator for a new request.');
      }

      const details = [
        `Payment Proof Submitted (${tx.transactionCode})`,
        dto.senderAccountNumber?.trim() ? `Sender Number: ${dto.senderAccountNumber.trim()}` : null,
        dto.agentTransactionId?.trim() ? `Transaction ID: ${dto.agentTransactionId.trim()}` : null,
        dto.message?.trim() ? `Note: ${dto.message.trim()}` : null,
      ].filter(Boolean).join('\n');
      const messageRepo = manager.getRepository(MfsTransactionMessage);
      const message = await messageRepo.save(messageRepo.create({
        transactionId: tx.id,
        senderId: actor.id,
        senderName: actor.fullName,
        senderRole: actor.roleName,
        content: details,
        attachmentData: file.buffer,
        attachmentMimeType: file.mimetype,
        attachmentFileName: basename(file.originalname).replace(/[^\w.-]/g, '_').slice(0, 255),
        readAt: null,
      }));

      tx.status = MfsTransactionStatus.PROCESSING;
      tx.verificationStatus = MfsVerificationStatus.UNVERIFIED;
      tx.senderAccountNumber = dto.senderAccountNumber?.trim() || null;
      tx.customerReference = dto.agentTransactionId?.trim() || null;
      tx.paymentScreenshotUrl = `/api/v1/agent/cash-operation-requests/${tx.id}/proof`;
      tx.proofSubmittedAt = now;
      tx.proofMessageId = message.id;
      const saved = await txRepo.save(tx);
      await manager.getRepository(AuditLog).save(manager.getRepository(AuditLog).create({
        actorUserId: actor.id,
        targetUserId: actor.id,
        action: 'ADMIN_CASH_OPERATION_PROOF_SUBMITTED',
        module: 'agent_balance_cycle',
        description: `Submitted payment proof for admin ${tx.transactionType.toLowerCase()} request ${tx.transactionCode}`,
        oldValues: null,
        newValues: {
          transactionId: tx.id,
          transactionCode: tx.transactionCode,
          agentTransactionId: tx.customerReference,
          senderAccountNumber: tx.senderAccountNumber,
        },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      }));
      return {
        transaction: saved,
        message: {
          ...message,
          attachmentData: undefined,
          attachmentUrl: `/api/v1/agent/mfs/transactions/${tx.id}/messages/${message.id}/attachment`,
        },
      };
    });
  }

  async getAdminCashOperationProof(actor: AuthenticatedUser, transactionId: number) {
    const transaction = await this.txRepo.findOne({
      where: { id: transactionId, isAdminCashOperationRequest: true },
    });
    if (!transaction?.proofMessageId) throw new NotFoundException('Payment proof not found');
    return this.getTransactionMessageAttachment(actor, transactionId, transaction.proofMessageId);
  }

  async rejectAdminCashOperationRequest(
    actor: AuthenticatedUser,
    transactionId: number,
    dto: RejectAgentCashInRequestDto,
    meta: RequestMeta,
  ) {
    return this.dataSource.transaction(async (manager) => {
      const txRepo = manager.getRepository(MfsTransaction);
      const tx = await txRepo.createQueryBuilder('tx')
        .setLock('pessimistic_write')
        .where('tx.id = :transactionId', { transactionId })
        .andWhere('tx.isAdminCashOperationRequest = true')
        .getOne();
      if (!tx) throw new NotFoundException('Cash operation request not found');
      if (![MfsTransactionStatus.PENDING, MfsTransactionStatus.PROCESSING].includes(tx.status)) {
        throw new ConflictException(`This request is already ${tx.status.toLowerCase()}.`);
      }

      tx.status = MfsTransactionStatus.REJECTED;
      tx.verificationStatus = MfsVerificationStatus.FAILED;
      tx.rejectionReason = dto.reason.trim();
      tx.verifiedById = actor.id;
      tx.verifiedAt = new Date();
      const saved = await txRepo.save(tx);
      await this.createAgentNotification(
        manager,
        saved,
        'ADMIN_CASH_OPERATION_REJECTED',
        `${tx.transactionType === MfsTransactionType.CASH_IN ? 'Cash-in' : 'Cash-out'} request rejected`,
        `Your ${tx.transactionType.toLowerCase()} request of ৳${tx.amount} was rejected. ${tx.rejectionReason}`,
      );
      await this.recordAdminFinancialAudit(
        manager,
        actor,
        saved,
        'ADMIN_CASH_OPERATION_REJECTED',
        `Rejected admin ${tx.transactionType.toLowerCase()} request ${tx.transactionCode}`,
        meta,
      );
      return saved;
    });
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
      .andWhere("tx.transactionCode NOT LIKE 'SD-%'")
      .andWhere("tx.transactionCode NOT LIKE 'SDR-%'")
      .andWhere('(tx.isAdminCashOperationRequest = false OR tx.status = :completed OR tx.deadlineAt > :now OR tx.proofSubmittedAt IS NOT NULL)', {
        completed: MfsTransactionStatus.COMPLETED,
        now,
      })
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
        if (existingByIdem.agentId !== actor.id) {
          throw new ConflictException('Idempotency key is already in use');
        }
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

    const requestAmount = toDecimal(dto.amount);

    let saved: MfsTransaction;
    try {
      saved = await this.dataSource.transaction(async (manager) => {
        // Lock agent's user row to enforce atomic concurrent daily limit checks
        const agent = await manager
          .getRepository(User)
          .createQueryBuilder('u')
          .innerJoinAndSelect('u.role', 'role')
          .setLock('pessimistic_write')
          .where('u.id = :id', { id: actor.id })
          .getOne();
        if (!agent || agent.status !== UserStatus.ACTIVE || ![RoleName.AGENT, RoleName.STAR].includes(agent.role.name as RoleName)) {
          throw new BadRequestException('An active agent account is required to submit a transaction');
        }
        if (!agent.securityDepositApprovedAt || Number(agent.securityDepositAmount ?? 0) <= 0) {
          throw new BadRequestException('Complete your security deposit payment and wait for admin approval before using agent services');
        }

        const settingRepo = manager.getRepository(MfsCommissionSetting);
        const setting =
          (await settingRepo.findOne({ where: { agentId: actor.id } })) ??
          (await settingRepo.findOne({ where: { agentId: IsNull() } }));

        if (!setting || !setting.isActive) {
          throw new BadRequestException(
            'MFS transaction commission profile is currently inactive for your account',
          );
        }

        const category = await manager.getRepository(InvestmentPlan).findOne({
          where: { id: dto.categoryId, status: PlanStatus.ACTIVE, deletedAt: IsNull() },
        });
        if (!category) throw new BadRequestException('Selected category is not published');
        this.assertAgentCategory(agent, category);
        const paymentMethod = await manager.getRepository(PaymentMethod).findOne({
          where: { id: dto.paymentMethodId, status: PlanStatus.ACTIVE, deletedAt: IsNull() },
        });
        if (!paymentMethod) throw new BadRequestException('Selected company payment method is not active');
        if (category.categoryTier === CategoryTier.A && dto.transactionType === MfsTransactionType.CASH_IN) {
          throw new BadRequestException('Tier A Cash-in requires payment proof; submit it as a Cash-in request');
        }
        if (category.categoryTier === CategoryTier.A && dto.transactionType === MfsTransactionType.CASH_OUT) {
          throw new BadRequestException('Tier A Cash-out operations are performed by an administrator');
        }

        const minAmt = toDecimal(category.minAmount);
        const maxAmt = toDecimal(category.maxAmount);
        if (requestAmount.lt(minAmt) || requestAmount.gt(maxAmt)) {
          throw new BadRequestException(
            `Transaction amount for ${category.name} must be between ৳${formatMoney(minAmt)} and ৳${formatMoney(maxAmt)}`,
          );
        }

        const balanceAccount = await this.lockAgentBalance(manager, actor.id);
        if (
          dto.transactionType === MfsTransactionType.CASH_OUT &&
          requestAmount.gt(toDecimal(balanceAccount.balance))
        ) {
          throw new BadRequestException(
            `Insufficient available balance. Available: ৳${formatMoney(balanceAccount.balance)}`,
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
          .andWhere("tx.transactionCode NOT LIKE 'SD-%'")
          .andWhere("tx.transactionCode NOT LIKE 'SDR-%'")
          .andWhere('(tx.isAdminCashOperationRequest = false OR tx.status = :completed OR tx.deadlineAt > :now OR tx.proofSubmittedAt IS NOT NULL)', {
            completed: MfsTransactionStatus.COMPLETED,
            now,
          })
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
            ? (agent.customCashInRate ?? category.cashInRate)
            : (agent.customCashOutRate ?? category.cashOutRate);

        const estimatedCommission = calculateDailyCommission(requestAmount, rate);
        const txCode = this.generateTransactionCode();

        const txRepo = manager.getRepository(MfsTransaction);
        const savedTransaction = await txRepo.save(
          txRepo.create({
            transactionCode: txCode,
            agentId: actor.id,
            categoryId: category.id,
            categoryTierSnapshot: category.categoryTier,
            paymentChannelId: null,
            paymentMethodId: paymentMethod.id,
            channelCode: paymentMethod.methodName.slice(0, 30),
            transactionType: dto.transactionType,
            amount: formatMoney(requestAmount),
            externalReferenceId: extRef,
            customerReference: dto.customerReference?.trim() ?? null,
            senderAccountNumber: null,
            paymentScreenshotUrl: null,
            performedById: actor.id,
            cycleNumber: 0,
            balanceBefore: null,
            balanceAfter: null,
            rejectionReason: null,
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

        if (dto.transactionType === MfsTransactionType.CASH_OUT) {
          await this.applyBalanceChange(
            manager,
            savedTransaction,
            'CASH_OUT_RESERVED',
            requestAmount.negated(),
            requestAmount,
            `Reserved cash-out amount for ${savedTransaction.transactionCode}`,
          );
        }
        return savedTransaction;
      });
    } catch (error) {
      const databaseError = error as { code?: string; constraint?: string };
      if (databaseError.code === '23505') {
        if (databaseError.constraint?.includes('external_reference')) {
          throw new ConflictException('Duplicate external transaction reference ID');
        }
        if (databaseError.constraint?.includes('idempotency')) {
          const existing = dto.idempotencyKey
            ? await this.txRepo.findOne({ where: { idempotencyKey: dto.idempotencyKey } })
            : null;
          if (existing?.agentId === actor.id) return existing;
          throw new ConflictException('Idempotency key is already in use');
        }
        throw new ConflictException('Duplicate transaction detected');
      }
      throw error;
    }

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

  async approveAgentCashInRequest(
    actor: AuthenticatedUser,
    transactionId: number,
    dto: VerifyMfsTransactionDto,
    meta: RequestMeta,
  ) {
    const request = await this.txRepo.findOne({ where: { id: transactionId } });
    if (!request || request.isAdminCashOperationRequest || request.paymentMethodId == null || request.transactionType !== MfsTransactionType.CASH_IN) {
      throw new NotFoundException('Cash-in request not found');
    }
    return this.verifyAndCompleteTransaction(actor, transactionId, dto, meta);
  }

  async rejectAgentCashInRequest(
    actor: AuthenticatedUser,
    transactionId: number,
    dto: RejectAgentCashInRequestDto,
    meta: RequestMeta,
  ) {
    const request = await this.txRepo.findOne({ where: { id: transactionId } });
    if (!request || request.isAdminCashOperationRequest || request.paymentMethodId === null || request.transactionType !== MfsTransactionType.CASH_IN) {
      throw new NotFoundException('Cash-in request not found');
    }
    return this.updateTransactionStatus(actor, transactionId, {
      status: MfsTransactionStatus.REJECTED,
      remarks: dto.reason.trim(),
    }, meta);
  }

  async verifyAndCompleteTransaction(
    actor: AuthenticatedUser,
    transactionId: number,
    dto: VerifyMfsTransactionDto,
    meta: RequestMeta,
    now = new Date(),
    requireAdminCashOperationRequest = false,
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
      if (requireAdminCashOperationRequest && !tx.isAdminCashOperationRequest) {
        throw new NotFoundException('Cash operation request not found');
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

      if (
        tx.status !== MfsTransactionStatus.PENDING &&
        tx.status !== MfsTransactionStatus.PROCESSING
      ) {
        throw new ConflictException(`Cannot complete transaction in ${tx.status} status`);
      }

      if (tx.isAdminCashOperationRequest) {
        if (!tx.proofSubmittedAt || !tx.proofMessageId || !tx.paymentScreenshotUrl) {
          throw new BadRequestException('The agent must submit payment proof before approval');
        }
        if (
          !tx.deadlineAt ||
          tx.proofSubmittedAt.getTime() > tx.deadlineAt.getTime()
        ) {
          throw new ConflictException('This request expired before the agent submitted proof');
        }
        const agent = await manager.getRepository(User).createQueryBuilder('user')
          .innerJoinAndSelect('user.role', 'role')
          .where('user.id = :agentId', { agentId: tx.agentId })
          .setLock('pessimistic_write')
          .getOne();
        const category = tx.categoryId === null ? null : await manager.getRepository(InvestmentPlan).findOne({
          where: { id: tx.categoryId, status: PlanStatus.ACTIVE, deletedAt: IsNull() },
        });
        if (
          !agent ||
          agent.status !== UserStatus.ACTIVE ||
          ![RoleName.AGENT, RoleName.STAR].includes(agent.role.name as RoleName) ||
          !category
        ) {
          throw new BadRequestException('The agent or service category is no longer active');
        }
        this.assertAgentCategory(agent, category);
        const balance = await this.lockAgentBalance(manager, tx.agentId);
        const heldAdminCashIn = await this.getAdminCashOperationHeldBalance(
          manager,
          tx.agentId,
        );
        const pending = await this.getPendingAdminCashOperationAmount(
          manager, tx.agentId, tx.transactionType, now, tx.id,
        );
        const securityDepositLimit =
          agent.securityDepositApprovedAt && agent.securityDepositAmount
            ? toDecimal(agent.securityDepositAmount)
            : new Decimal(0);
        let currentMaximum = tx.transactionType === MfsTransactionType.CASH_IN
          ? securityDepositLimit.gt(0)
            ? securityDepositLimit.minus(heldAdminCashIn).minus(pending)
            : new Decimal(0)
          : Decimal.min(toDecimal(balance.balance), heldAdminCashIn).minus(pending);
        currentMaximum = Decimal.max(0, currentMaximum);
        if (toDecimal(tx.amount).gt(currentMaximum)) {
          throw new ConflictException(
            `Agent limits changed. The request can no longer be approved; current maximum is ৳${formatMoney(currentMaximum)}.`,
          );
        }
      }

      if (tx.paymentMethodId != null && !tx.isAdminCashOperationRequest) {
        const category = tx.categoryId === null ? null : await manager.getRepository(InvestmentPlan).findOne({ where: { id: tx.categoryId } });
        if (tx.categoryTierSnapshot === CategoryTier.A) {
          if (!category || category.categoryTier !== CategoryTier.A) {
            throw new BadRequestException('Cash-in request category is no longer eligible for the Tier A balance cycle');
          }
          const agent = await manager.getRepository(User).findOne({ where: { id: tx.agentId }, relations: ['role'] });
          if (!agent || agent.status !== UserStatus.ACTIVE || agent.agentCategory !== AgentCategory.A || ![RoleName.AGENT, RoleName.STAR].includes(agent.role.name as RoleName)) {
            throw new BadRequestException('The agent account must be active to approve this Cash-in request');
          }
          const balance = await this.lockAgentBalance(manager, tx.agentId);
          const pendingCashIns = await this.getPendingCashInAmount(manager, tx.agentId, now, tx.id);
          const depositLimit = toDecimal(agent.securityDepositApprovedAt ? agent.securityDepositAmount ?? 0 : 0);
          const cashInCapacity = Decimal.max(
            0,
            depositLimit.minus(toDecimal(balance.balance)).minus(pendingCashIns),
          );
          if (toDecimal(tx.amount).gt(cashInCapacity)) {
            throw new ConflictException(
              `Agent limits changed. This Cash-in request exceeds available deposit capacity (৳${formatMoney(cashInCapacity)}).`,
            );
          }
          const dailyRemaining = await this.getAdminCashOperationDailyRemaining(
            manager,
            tx.agentId,
            MfsTransactionType.CASH_IN,
            now,
            tx.id,
          );
          if (dailyRemaining !== null && toDecimal(tx.amount).gt(dailyRemaining)) {
            throw new ConflictException(
              `Agent daily limit exceeded. Remaining Cash-in limit is ৳${formatMoney(dailyRemaining)}.`,
            );
          }
        } else if (tx.categoryTierSnapshot === CategoryTier.B) {
          if (!category || category.categoryTier !== CategoryTier.B) {
            throw new BadRequestException('Transaction category is no longer eligible for Tier B');
          }
          const userRepo = manager.getRepository(User);
          if (typeof userRepo?.findOne === 'function') {
            const agent = await userRepo.findOne({ where: { id: tx.agentId }, relations: ['role'] });
            if (!agent || agent.status !== UserStatus.ACTIVE || agent.agentCategory !== AgentCategory.B || ![RoleName.AGENT, RoleName.STAR].includes(agent.role.name as RoleName)) {
              throw new BadRequestException('The agent account must be active to verify this Tier B transaction');
            }
          }
        }
      }

      // Rate is snapshotted when the agent submits the transaction. Admin changes
      // to a category apply to future transactions only.
      const rate = tx.commissionRate;

      // Always calculate commission on backend from verified transaction amount
      const commissionAmount = tx.categoryTierSnapshot === CategoryTier.A
        ? '0.00'
        : calculateDailyCommission(tx.amount, rate);
      const commissionDate = getDhakaDateString(tx.transactionDate);

      tx.verificationStatus = MfsVerificationStatus.VERIFIED;
      tx.status = MfsTransactionStatus.COMPLETED;
      tx.commissionRate = formatMoney(rate);
      tx.commissionAmount = commissionAmount;
      tx.commissionGenerated =
        tx.categoryTierSnapshot !== CategoryTier.A &&
        toDecimal(commissionAmount).gt(0);
      tx.verifiedById = actor.id;
      tx.verifiedAt = now;
      if (tx.paymentMethodId != null) tx.performedById = actor.id;
      const savedTx = await txRepo.save(tx);

      if (savedTx.categoryId !== null) {
        if (savedTx.transactionType === MfsTransactionType.CASH_IN) {
          await this.applyBalanceChange(
            manager,
            savedTx,
            savedTx.isAdminCashOperationRequest ? 'ADMIN_CASH_IN' : 'CASH_IN_CREDIT',
            toDecimal(savedTx.amount),
            new Decimal(0),
            `${savedTx.isAdminCashOperationRequest ? 'Admin cash-in' : 'Cash-in'} credited to agent balance for ${savedTx.transactionCode}`,
          );
        } else {
          await this.applyBalanceChange(
            manager,
            savedTx,
            savedTx.isAdminCashOperationRequest ? 'ADMIN_CASH_OUT' : 'CASH_OUT_SETTLEMENT',
            savedTx.isAdminCashOperationRequest ? toDecimal(savedTx.amount).negated() : new Decimal(0),
            savedTx.isAdminCashOperationRequest ? new Decimal(0) : toDecimal(savedTx.amount).negated(),
            savedTx.isAdminCashOperationRequest
              ? `Admin cash-out completed for ${savedTx.transactionCode}`
              : `Cash-out settled from reserved balance for ${savedTx.transactionCode}`,
          );
        }
      }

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

      if (!existingComm && savedTx.categoryTierSnapshot !== CategoryTier.A && toDecimal(commissionAmount).gt(0)) {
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

        const userRepo = manager.getRepository(User);
        if (typeof userRepo?.createQueryBuilder === 'function') {
          await userRepo
            .createQueryBuilder('u')
            .setLock('pessimistic_write')
            .where('u.id = :id', { id: savedTx.agentId })
            .getOne();
        }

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

      if (savedTx.isAdminCashOperationRequest) {
        const isCashIn = savedTx.transactionType === MfsTransactionType.CASH_IN;
        await this.createAgentNotification(
          manager,
          savedTx,
          'ADMIN_CASH_OPERATION_APPROVED',
          `${isCashIn ? 'Cash-in' : 'Cash-out'} request approved`,
          `Your ${isCashIn ? 'cash-in' : 'cash-out'} request of ৳${savedTx.amount} has been approved. The balance and applicable commission have been updated.`,
        );
        await this.recordAdminFinancialAudit(
          manager,
          actor,
          savedTx,
          'ADMIN_CASH_OPERATION_APPROVED',
          `Approved admin ${savedTx.transactionType.toLowerCase()} request ${savedTx.transactionCode}`,
          meta,
        );
      } else if (savedTx.paymentMethodId !== null && savedTx.categoryTierSnapshot === CategoryTier.A) {
        await this.createAgentNotification(
          manager,
          savedTx,
          'CASH_IN_SUCCESS',
          'Cash-in Successful',
          `Your Cash-in request of ৳${savedTx.amount} has been approved and added to your account.`,
        );
        await this.recordAdminFinancialAudit(manager, actor, savedTx, 'AGENT_CASH_IN_APPROVED', `Approved Tier A Cash-in request ${savedTx.transactionCode}`, meta);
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

      if (tx.categoryTierSnapshot === CategoryTier.A) {
        const category = tx.categoryId === null
          ? null
          : await manager.getRepository(InvestmentPlan).findOne({ where: { id: tx.categoryId }, withDeleted: true });
        if (!category || category.categoryTier !== CategoryTier.A) {
          throw new BadRequestException('This balance-cycle transaction must retain its Tier A category');
        }
      }

      if (dto.status === MfsTransactionStatus.COMPLETED) {
        throw new BadRequestException(
          'Use the /verify endpoint to mark a transaction COMPLETED and generate commission',
        );
      }
      if (tx.transactionCode.startsWith('SD-') || tx.transactionCode.startsWith('SDR-')) {
        throw new BadRequestException('Security deposit ledger entries cannot be modified from MFS transactions.');
      }
      if (tx.isAdminCashOperationRequest) {
        throw new BadRequestException('Use the cash operation request approve or reject endpoint');
      }

      const wasCommissionGenerated = tx.commissionGenerated;
      const wasCompleted = tx.status === MfsTransactionStatus.COMPLETED;
      const isTerminal = [
        MfsTransactionStatus.FAILED,
        MfsTransactionStatus.REJECTED,
        MfsTransactionStatus.REVERSED,
        MfsTransactionStatus.REFUNDED,
      ].includes(tx.status);
      if (isTerminal) {
        throw new ConflictException(`Transaction is already ${tx.status}`);
      }
      const isReversal =
        dto.status === MfsTransactionStatus.REVERSED ||
        dto.status === MfsTransactionStatus.REFUNDED;
      if (wasCompleted !== isReversal) {
        throw new BadRequestException(
          wasCompleted
            ? 'A completed transaction can only be reversed or refunded'
            : 'Only a completed transaction can be reversed or refunded',
        );
      }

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
        if (dto.status === MfsTransactionStatus.REJECTED && tx.paymentMethodId !== null) {
          tx.rejectionReason = dto.remarks.trim();
        } else {
          tx.notes = dto.remarks.trim();
        }
      }

      if (tx.paymentMethodId !== null && tx.categoryTierSnapshot === CategoryTier.A) {
        const category = tx.categoryId === null ? null : await manager.getRepository(InvestmentPlan).findOne({ where: { id: tx.categoryId } });
        if (!category || category.categoryTier !== CategoryTier.A) {
          throw new BadRequestException('Cash-in request category is no longer eligible for the Tier A balance cycle');
        }
        tx.performedById = actor.id;
      } else if (tx.paymentMethodId !== null) {
        tx.performedById = actor.id;
      }

      const savedTx = await txRepo.save(tx);

      if (
        savedTx.paymentMethodId !== null &&
        savedTx.categoryTierSnapshot === CategoryTier.A &&
        savedTx.status === MfsTransactionStatus.REJECTED
      ) {
        await this.createAgentNotification(
          manager,
          savedTx,
          'CASH_IN_REJECTED',
          'Cash-in Request Rejected',
          savedTx.rejectionReason || 'Your Cash-in request was rejected by an administrator.',
        );
        await this.recordAdminFinancialAudit(manager, actor, savedTx, 'AGENT_CASH_IN_REJECTED', `Rejected Tier A Cash-in request ${savedTx.transactionCode}`, meta);
      }

      if (savedTx.categoryId !== null) {
        const amount = toDecimal(savedTx.amount);
        if (wasCompleted) {
          await this.applyBalanceChange(
            manager,
            savedTx,
            savedTx.transactionType === MfsTransactionType.CASH_IN
              ? 'CASH_IN_REVERSAL'
              : 'CASH_OUT_REVERSAL',
            savedTx.transactionType === MfsTransactionType.CASH_IN
              ? amount.negated()
              : amount,
            new Decimal(0),
            `Reversed completed ${savedTx.transactionType.toLowerCase()} for ${savedTx.transactionCode}`,
          );
        } else if (
          savedTx.transactionType === MfsTransactionType.CASH_OUT &&
          (dto.status === MfsTransactionStatus.FAILED ||
            dto.status === MfsTransactionStatus.REJECTED)
        ) {
          await this.applyBalanceChange(
            manager,
            savedTx,
            'CASH_OUT_RELEASE',
            amount,
            amount.negated(),
            `Released rejected cash-out reservation for ${savedTx.transactionCode}`,
          );
        }
      }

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

          const userRepo = manager.getRepository(User);
          if (typeof userRepo?.createQueryBuilder === 'function') {
            await userRepo
              .createQueryBuilder('u')
              .setLock('pessimistic_write')
              .where('u.id = :id', { id: savedTx.agentId })
              .getOne();
          }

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

    const safeLimitStatus = async () => {
      try {
        return await this.getAgentDailyLimitStatus(agentId, now);
      } catch {
        return {
          limitMode: MfsLimitMode.COMBINED,
          resetPolicy: MfsLimitResetPolicy.CALENDAR_DAY,
          windowStart: getDhakaDayStart(now).toISOString(),
          cashInRate: '0.00',
          cashOutRate: '0.00',
          minTransactionAmount: '0.00',
          maxTransactionAmount: '0.00',
          dailyCombinedLimit: '0.00',
          dailyCashInLimit: '0.00',
          dailyCashOutLimit: '0.00',
          cashInUsed: '0.00',
          cashOutUsed: '0.00',
          totalUsed: '0.00',
          remainingCombined: '0.00',
          remainingCashIn: '0.00',
          remainingCashOut: '0.00',
          isActive: false,
        };
      }
    };

    const [
      limitStatus,
      commissions,
      transactions,
      latestLedger,
      withdrawals,
      agentBalance,
      agent,
      dailyCommissions,
      heldAdminCashIn,
      pendingAdminCashIn,
      pendingAdminCashOut,
    ] = await Promise.all([
      safeLimitStatus(),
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
          commissionModel: In([
            CommissionModelType.TRANSACTION,
            CommissionModelType.FIXED,
          ]),
        },
      }),
      this.getAgentBalance(agentId),
      this.dataSource.getRepository(User).findOne({
        where: { id: agentId },
        select: [
          'id',
          'agentCategory',
          'agentCategoryId',
          'securityDepositAmount',
          'securityDepositApprovedAt',
        ],
      }),
      this.dataSource.getRepository(Commission).find({ where: { agentId } }),
      this.getAdminCashOperationHeldBalance(this.dataSource.manager, agentId),
      this.getPendingAdminCashOperationAmount(
        this.dataSource.manager,
        agentId,
        MfsTransactionType.CASH_IN,
        now,
      ),
      this.getPendingAdminCashOperationAmount(
        this.dataSource.manager,
        agentId,
        MfsTransactionType.CASH_OUT,
        now,
      ),
    ]);

    const agentCategory = agent?.agentCategoryId
      ? await this.dataSource.getRepository(InvestmentPlan).findOne({
        where: { id: agent.agentCategoryId },
        select: ['id', 'name', 'categoryTier'],
      })
      : null;

    // Exclude internal security-deposit ledger mirror rows (SD-# / SDR-#) from MFS cash-in/out stats
    const mfsTransactions = transactions.filter(
      (tx) =>
        !tx.transactionCode.startsWith('SD-') &&
        !tx.transactionCode.startsWith('SDR-'),
    );

    const todayCompletedTx = mfsTransactions.filter(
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

    const lifetimeCashIn = mfsTransactions
      .filter((tx) => tx.status === MfsTransactionStatus.COMPLETED && tx.transactionType === MfsTransactionType.CASH_IN)
      .reduce((sum, tx) => sum.plus(toDecimal(tx.amount)), new Decimal(0));
    const lifetimeCashOut = mfsTransactions
      .filter((tx) => tx.status === MfsTransactionStatus.COMPLETED && tx.transactionType === MfsTransactionType.CASH_OUT)
      .reduce((sum, tx) => sum.plus(toDecimal(tx.amount)), new Decimal(0));
    const completedCashInCount = mfsTransactions.filter((tx) => tx.status === MfsTransactionStatus.COMPLETED && tx.transactionType === MfsTransactionType.CASH_IN).length;
    const completedCashOutCount = mfsTransactions.filter((tx) => tx.status === MfsTransactionStatus.COMPLETED && tx.transactionType === MfsTransactionType.CASH_OUT).length;

    const isActivePendingTx = (t: MfsTransaction) => {
      if (
        t.status !== MfsTransactionStatus.PENDING &&
        t.status !== MfsTransactionStatus.PROCESSING
      ) {
        return false;
      }
      if (
        t.isAdminCashOperationRequest &&
        !t.proofSubmittedAt &&
        t.deadlineAt &&
        t.deadlineAt.getTime() <= now.getTime()
      ) {
        return false;
      }
      return true;
    };

    const pendingTransactionCount = mfsTransactions.filter(isActivePendingTx).length;
    const rejectedTransactionCount = mfsTransactions.filter(
      (tx) =>
        tx.status === MfsTransactionStatus.REJECTED ||
        tx.status === MfsTransactionStatus.FAILED,
    ).length;

    const activeCommissions = commissions.filter(
      (c) => c.status !== CommissionStatus.REVERSED,
    );

    const lifetimeCashInCommission = activeCommissions
      .filter((c) => c.transactionType === MfsTransactionType.CASH_IN)
      .reduce((sum, c) => sum.plus(toDecimal(c.commissionAmount)), new Decimal(0));

    const lifetimeCashOutCommission = activeCommissions
      .filter((c) => c.transactionType === MfsTransactionType.CASH_OUT)
      .reduce((sum, c) => sum.plus(toDecimal(c.commissionAmount)), new Decimal(0));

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

    const fixedActiveCommissions = dailyCommissions.filter((c) => c.status !== CommissionStatus.REVERSED);
    const lifetimeDailyCommission = fixedActiveCommissions
      .reduce((sum, commission) => sum.plus(toDecimal(commission.commissionAmount)), new Decimal(0));
    const pendingDailyCommission = dailyCommissions
      .filter((c) => c.status === CommissionStatus.PENDING)
      .reduce((sum, commission) => sum.plus(toDecimal(commission.commissionAmount)), new Decimal(0));
    const todaysFixedCommission = fixedActiveCommissions
      .filter((commission) => commission.commissionDate === todayStr)
      .reduce((sum, commission) => sum.plus(toDecimal(commission.commissionAmount)), new Decimal(0));

    const monthlyCommission = activeCommissions
      .filter((c) => c.commissionDate.startsWith(monthPrefix))
      .reduce((sum, c) => sum.plus(toDecimal(c.commissionAmount)), new Decimal(0))
      .plus(fixedActiveCommissions
        .filter((c) => c.commissionDate.startsWith(monthPrefix))
        .reduce((sum, c) => sum.plus(toDecimal(c.commissionAmount)), new Decimal(0)));

    const pendingCommission = mfsTransactions
      .filter(isActivePendingTx)
      .reduce((sum, t) => sum.plus(toDecimal(t.commissionAmount)), new Decimal(0))
      .plus(pendingDailyCommission);

    const pendingWithdrawalAmount = withdrawals
      .filter(
        (w) =>
          w.status === WithdrawalStatus.PENDING ||
          w.status === WithdrawalStatus.PROCESSING,
      )
      .reduce((sum, w) => sum.plus(toDecimal(w.amount)), new Decimal(0));

    const withdrawnCommission = withdrawals
      .filter(
        (w) =>
          w.status === WithdrawalStatus.APPROVED ||
          w.status === WithdrawalStatus.COMPLETED,
      )
      .reduce((sum, w) => sum.plus(toDecimal(w.amount)), new Decimal(0));

    const fixedLedger = await this.ledgerRepo.findOne({
      where: { agentId, commissionModel: CommissionModelType.FIXED }, order: { id: 'DESC' },
    });
    const transactionCommissionBalance = toDecimal(latestLedger?.balanceAfter ?? 0);
    const fixedCommissionBalance = toDecimal(fixedLedger?.balanceAfter ?? 0);
    const availableCommissionBalance = transactionCommissionBalance
      .plus(fixedCommissionBalance);
    const totalCommissionEarned = activeCommissions
      .reduce((sum, commission) => sum.plus(toDecimal(commission.commissionAmount)), new Decimal(0))
      .plus(fixedActiveCommissions.reduce((sum, commission) => sum.plus(toDecimal(commission.commissionAmount)), new Decimal(0)));

    const availableBalanceDec = toDecimal(agentBalance?.balance ?? 0);
    const securityDepositLimit =
      agent?.securityDepositApprovedAt && agent.securityDepositAmount
        ? toDecimal(agent.securityDepositAmount)
        : new Decimal(0);
    const securityDepositApproved = Boolean(
      agent?.securityDepositApprovedAt && securityDepositLimit.gt(0),
    );
    const cashInLimit = securityDepositApproved
      ? Decimal.max(0, securityDepositLimit.minus(heldAdminCashIn).minus(pendingAdminCashIn))
      : new Decimal(0);
    const cashOutLimit = Decimal.max(
      0,
      Decimal.min(availableBalanceDec, heldAdminCashIn).minus(pendingAdminCashOut),
    );

    return {
      todaysCashIn: formatMoney(todaysCashIn),
      todaysCashOut: formatMoney(todaysCashOut),
      lifetimeCashIn: formatMoney(lifetimeCashIn),
      lifetimeCashOut: formatMoney(lifetimeCashOut),
      lifetimeCashInCount: completedCashInCount,
      lifetimeCashOutCount: completedCashOutCount,
      lifetimeTransactionCount: mfsTransactions.length,
      completedTransactionCount: completedCashInCount + completedCashOutCount,
      pendingTransactionCount,
      rejectedTransactionCount,
      totalCommissionEarned: formatMoney(totalCommissionEarned),
      lifetimeCashInCommission: formatMoney(lifetimeCashInCommission),
      lifetimeCashOutCommission: formatMoney(lifetimeCashOutCommission),
      lifetimeDailyCommission: formatMoney(lifetimeDailyCommission),
      totalDailyVolume: formatMoney(todaysCashIn.plus(todaysCashOut)),
      todaysCashInCommission: formatMoney(todaysCashInCommission),
      todaysCashOutCommission: formatMoney(todaysCashOutCommission),
      todaysTotalCommission: formatMoney(
        todaysCashInCommission.plus(todaysCashOutCommission).plus(todaysFixedCommission),
      ),
      todaysDailyCommission: formatMoney(todaysFixedCommission),
      monthlyCommission: formatMoney(monthlyCommission),
      availableCommissionBalance: formatMoney(availableCommissionBalance),
      transactionCommissionBalance: formatMoney(transactionCommissionBalance),
      fixedCommissionBalance: formatMoney(fixedCommissionBalance),
      pendingCommission: formatMoney(pendingCommission),
      pendingWithdrawalAmount: formatMoney(pendingWithdrawalAmount),
      withdrawnCommission: formatMoney(withdrawnCommission),
      securityDepositAmount: formatMoney(securityDepositLimit),
      securityDepositApproved,
      heldAdminCashIn: formatMoney(heldAdminCashIn),
      cashInLimit: formatMoney(cashInLimit),
      cashOutLimit: formatMoney(cashOutLimit),
      agentBalance,
      agentCategory: agent?.agentCategory ?? null,
      agentCategoryName: agentCategory?.name ?? null,
      agentCategoryTier: agentCategory?.categoryTier ?? agent?.agentCategory ?? null,
      effectiveDailyCommissionRate:
        agent?.agentCategory === AgentCategory.A
          ? (agent.customDailyCommissionRate ?? agentCategory?.dailyCommissionRate ?? null)
          : null,
      effectiveCashInRate:
        agent?.agentCategory === AgentCategory.B
          ? (agent.customCashInRate ?? agentCategory?.cashInRate ?? null)
          : agent?.agentCategory === AgentCategory.A
            ? '0.00'
            : null,
      effectiveCashOutRate:
        agent?.agentCategory === AgentCategory.B
          ? (agent.customCashOutRate ?? agentCategory?.cashOutRate ?? null)
          : agent?.agentCategory === AgentCategory.A
            ? '0.00'
            : null,
      limitStatus,
    };
  }

  async getAgentIdByEmail(email: string) {
    const agent = await this.dataSource.getRepository(User)
      .createQueryBuilder('agent')
      .where('LOWER(agent.email) = LOWER(:email)', { email: email.trim() })
      .andWhere('agent.deletedAt IS NULL')
      .getOne();
    if (!agent) throw new NotFoundException('Agent account not found');
    return agent.id;
  }

  async getAgentDashboardSummaryByEmail(email: string, now: Date = new Date()) {
    const agentId = await this.getAgentIdByEmail(email);
    return this.getAgentDashboardSummary(agentId, now);
  }

  async getAdminDashboardSummary() {
    return fetchAdminDashboardSummary(this.txRepo, this.dataSource);
  }

  async listTransactions(options: {
    agentId?: number;
    categoryId?: number;
    channelCode?: MfsChannelCode | string;
    transactionType?: MfsTransactionType;
    status?: MfsTransactionStatus;
    amount?: string;
    dateFrom?: string;
    dateTo?: string;
    paymentMethodId?: number;
    cashInRequestOnly?: boolean;
    adminCashOperationRequestOnly?: boolean;
    search?: string;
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
      .leftJoinAndSelect('tx.paymentMethod', 'paymentMethod')
      .leftJoin('tx.performedBy', 'performedBy')
      .addSelect(['performedBy.id', 'performedBy.fullName'])
      .leftJoinAndSelect('tx.category', 'category')
      .andWhere("tx.transactionCode NOT LIKE 'SD-%'")
      .andWhere("tx.transactionCode NOT LIKE 'SDR-%'")
      .orderBy('tx.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    if (options.agentId) {
      qb.andWhere('tx.agentId = :agentId', { agentId: options.agentId });
    }
    if (options.categoryId) {
      qb.andWhere('tx.categoryId = :categoryId', { categoryId: options.categoryId });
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
    if (options.amount !== undefined && options.amount.trim() !== '') {
      qb.andWhere('tx.amount = :amount', { amount: options.amount.trim() });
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
    if (options.paymentMethodId) qb.andWhere('tx.paymentMethodId = :paymentMethodId', { paymentMethodId: options.paymentMethodId });
    if (options.cashInRequestOnly) {
      qb.andWhere("tx.categoryTierSnapshot = 'A'")
        .andWhere('tx.isAdminCashOperationRequest = false');
    }
    if (options.adminCashOperationRequestOnly) qb.andWhere('tx.isAdminCashOperationRequest = true');
    if (options.search?.trim()) {
      qb.andWhere(
        '(tx.transactionCode ILIKE :search OR tx.customerReference ILIKE :search OR tx.externalReferenceId ILIKE :search OR tx.senderAccountNumber ILIKE :search)',
        { search: `%${options.search.trim()}%` },
      );
    }

    const [items, total] = await qb.getManyAndCount();
    return {
      items,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async listTransactionCommissions(options: {
    agentId?: number;
    paymentMethodId?: number;
    channelCode?: MfsChannelCode | string;
    transactionType?: MfsTransactionType;
    status?: CommissionStatus | string;
    commissionRate?: number;
    dateFrom?: string;
    dateTo?: string;
    search?: string;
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
      .leftJoinAndSelect('tx.category', 'category')
      .orderBy('tc.commissionDate', 'DESC')
      .addOrderBy('tc.id', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    if (options.agentId) {
      qb.andWhere('tc.agentId = :agentId', { agentId: options.agentId });
    }
    if (options.paymentMethodId) {
      qb.andWhere('tx.paymentMethodId = :paymentMethodId', { paymentMethodId: options.paymentMethodId });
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
    if (options.status) {
      qb.andWhere('tc.status = :commStatus', { commStatus: options.status });
    } else {
      qb.andWhere('tc.status != :reversedStatus', {
        reversedStatus: CommissionStatus.REVERSED,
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
    if (options.search?.trim()) {
      const search = `%${options.search.trim()}%`;
      qb.andWhere(
        '(CAST(tc.id AS TEXT) ILIKE :search OR tc.channelCode ILIKE :search OR tc.transactionType ILIKE :search OR tc.status ILIKE :search OR CAST(tc.commissionDate AS TEXT) ILIKE :search OR tx.transactionCode ILIKE :search)',
        { search },
      );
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
    return fetchAdminReports(this.txCommRepo, options);
  }
}
