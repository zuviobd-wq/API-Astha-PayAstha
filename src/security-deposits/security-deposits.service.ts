import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Decimal } from 'decimal.js';
import { DataSource, In, IsNull, Repository } from 'typeorm';
import { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import { ReferralsService } from '../referrals/referrals.service.js';
import { PlanStatus } from '../common/enums/investment.enum.js';
import { AgentCategory } from '../common/enums/agent-category.enum.js';
import { CategoryTier } from '../common/enums/category-tier.enum.js';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface.js';
import { InvestmentPlan } from '../investment-plans/entities/investment-plan.entity.js';
import { PaymentMethod } from '../payment-methods/entities/payment-method.entity.js';
import { AgentPaymentAccount } from '../agent-payment-accounts/agent-payment-accounts.entity.js';
import { User } from '../users/entities/user.entity.js';
import { AgentNotification } from '../mfs-commissions/entities/agent-notification.entity.js';
import { AgentBalance } from '../mfs-commissions/entities/agent-balance.entity.js';
import { AgentBalanceLedger } from '../mfs-commissions/entities/agent-balance-ledger.entity.js';
import { MfsTransaction } from '../mfs-commissions/entities/mfs-transaction.entity.js';
import {
  MfsTransactionStatus,
  MfsTransactionType,
  MfsVerificationStatus,
} from '../common/enums/investment.enum.js';
import type { CreateSecurityDepositPaymentDto } from './dto/security-deposit.dto.js';
import type { CreateSecurityDepositReturnDto } from './dto/security-deposit-return.dto.js';
import { SecurityDepositPayment, SecurityDepositStatus } from './entities/security-deposit-payment.entity.js';
import { SecurityDepositReturn, SecurityDepositReturnStatus } from './entities/security-deposit-return.entity.js';

@Injectable()
export class SecurityDepositsService {
  constructor(
    @InjectRepository(SecurityDepositPayment) private readonly payments: Repository<SecurityDepositPayment>,
    @InjectRepository(InvestmentPlan) private readonly plans: Repository<InvestmentPlan>,
    @InjectRepository(PaymentMethod) private readonly paymentMethods: Repository<PaymentMethod>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly dataSource: DataSource,
    private readonly audit: AuditLogsService,
    @Optional() private readonly referralsService?: ReferralsService,
  ) {}

  private async recordDepositBalanceMovement(
    manager: import('typeorm').EntityManager,
    input: {
      agentId: number;
      amount: string;
      direction: 'CREDIT' | 'DEBIT';
      transactionCode: string;
      externalReferenceId: string;
      idempotencyKey: string;
      description: string;
      adminId: number;
      categoryId?: number;
      categoryTier?: string;
      paymentMethodId?: number;
      senderAccountNumber?: string;
      paymentScreenshotUrl?: string;
    },
    now: Date,
  ) {
    const balances = manager.getRepository(AgentBalance);
    await balances.createQueryBuilder()
      .insert()
      .values({ agentId: input.agentId, balance: '0.00', reservedBalance: '0.00' })
      .orIgnore()
      .execute();
    const account = await balances.createQueryBuilder('balance')
      .setLock('pessimistic_write')
      .where('balance.agentId = :agentId', { agentId: input.agentId })
      .getOne();
    if (!account) throw new ConflictException('Could not lock the agent available balance');
    const amount = new Decimal(input.amount);
    const before = new Decimal(account.balance);
    const after = input.direction === 'CREDIT' ? before.plus(amount) : before.minus(amount);
    if (after.lt(0)) throw new ConflictException('Available balance changed; this security deposit movement cannot be completed');

    const transactionType = input.direction === 'CREDIT'
      ? MfsTransactionType.CASH_IN
      : MfsTransactionType.CASH_OUT;
    const transactions = manager.getRepository(MfsTransaction);
    const transaction = await transactions.save(transactions.create({
      transactionCode: input.transactionCode,
      agentId: input.agentId,
      categoryId: input.categoryId ?? null,
      categoryTierSnapshot: input.categoryTier ?? null,
      paymentChannelId: null,
      paymentMethodId: input.paymentMethodId ?? null,
      channelCode: 'ADMIN',
      transactionType,
      amount: amount.toFixed(2),
      externalReferenceId: input.externalReferenceId,
      customerReference: input.senderAccountNumber ?? null,
      senderAccountNumber: input.senderAccountNumber ?? null,
      paymentScreenshotUrl: input.paymentScreenshotUrl ?? null,
      performedById: input.adminId,
      requiresAgentAcknowledgement: false,
      agentAcknowledgedAt: null,
      cycleNumber: 0,
      transactionDate: now,
      verificationStatus: MfsVerificationStatus.VERIFIED,
      status: MfsTransactionStatus.COMPLETED,
      commissionRate: '0.00',
      commissionAmount: '0.00',
      commissionGenerated: false,
      verifiedById: input.adminId,
      verifiedAt: now,
      notes: input.description,
      rejectionReason: null,
      balanceBefore: before.toFixed(2),
      balanceAfter: after.toFixed(2),
      idempotencyKey: input.idempotencyKey,
    }));

    account.balance = after.toFixed(2);
    await balances.save(account);
    await manager.getRepository(AgentBalanceLedger).save(
      manager.getRepository(AgentBalanceLedger).create({
        agentId: input.agentId,
        mfsTransactionId: transaction.id,
        entryType: input.direction === 'CREDIT' ? 'ADMIN_CASH_IN' : 'ADMIN_CASH_OUT',
        amount: amount.toFixed(2),
        balanceBefore: before.toFixed(2),
        balanceAfter: after.toFixed(2),
        reservedBefore: account.reservedBalance,
        reservedAfter: account.reservedBalance,
        description: input.description,
      }),
    );
    return transaction;
  }

  async agentContext(agentId: number) {
    const agent = await this.users.findOne({ where: { id: agentId, deletedAt: IsNull() } });
    if (!agent || !agent.agentCategoryId) throw new NotFoundException('Agent category not found');
    const category = await this.plans.findOne({ where: { id: agent.agentCategoryId, deletedAt: IsNull() } });
    if (!category) throw new NotFoundException('Agent category not found');
    const [methods, history, agentBalance] = await Promise.all([
      this.paymentMethods.find({ where: { status: PlanStatus.ACTIVE, deletedAt: IsNull() }, order: { createdAt: 'DESC' } }),
      this.payments.find({ where: { agentId }, order: { createdAt: 'DESC' } }),
      this.dataSource.getRepository(AgentBalance).findOne({ where: { agentId } }),
    ]);
    return {
      category: {
        id: category.id,
        name: category.name,
        categoryTier: category.categoryTier,
        description: category.fullDescription || category.description,
        securityDepositAmount: category.securityDepositAmount,
        dailyCommissionRate: agent.customDailyCommissionRate ?? category.dailyCommissionRate,
        cashInRate: agent.customCashInRate ?? category.cashInRate,
        cashOutRate: agent.customCashOutRate ?? category.cashOutRate,
      },
      approved: agent.securityDepositApprovedAt !== null,
      securityDepositAmount: agent.securityDepositAmount,
      availableBalance: agentBalance?.balance ?? '0.00',
      paymentMethods: methods,
      history,
    };
  }

  async create(agentId: number, dto: CreateSecurityDepositPaymentDto) {
    const agent = await this.users.findOne({ where: { id: agentId, deletedAt: IsNull() } });
    if (!agent?.agentCategoryId) throw new NotFoundException('Agent category not found');
    const category = await this.plans.findOne({ where: { id: agent.agentCategoryId, status: PlanStatus.ACTIVE, deletedAt: IsNull() } });
    if (!category) throw new BadRequestException('Selected category is not active');
    const amount = new Decimal(dto.amount);
    if (!amount.isFinite() || amount.lte(0) || amount.decimalPlaces() > 2 || amount.gt('999999999999.99')) {
      throw new BadRequestException('Enter a valid positive security deposit amount');
    }
    const fixedDepositAmount = new Decimal(category.securityDepositAmount ?? 0);
    if (!agent.securityDepositApprovedAt && fixedDepositAmount.gt(0) && !amount.eq(fixedDepositAmount)) {
      throw new BadRequestException(`First security deposit must be exactly ৳${fixedDepositAmount.toFixed(2)}`);
    }
    const method = await this.paymentMethods.findOne({ where: { id: dto.paymentMethodId, status: PlanStatus.ACTIVE, deletedAt: IsNull() } });
    if (!method) throw new BadRequestException('Select an active company payment method');
    try {
      const saved = await this.payments.save(this.payments.create({
        agentId, categoryId: category.id, categoryName: category.name, categoryTier: category.categoryTier,
        depositMinSnapshot: amount.toFixed(2), depositMaxSnapshot: amount.toFixed(2),
        amount: amount.toFixed(2), paymentMethodId: method.id, paymentMethodName: String(method.methodName),
        receiverHolderName: method.accountHolderName, receiverAccountNumber: method.accountNumber, receiverAccountType: method.accountType,
        receiverBankName: method.bankName, receiverBranchName: method.branchName, receiverInstructions: method.instructions, receiverQrCodeUrl: method.qrCodeUrl,
        senderAccountNumber: dto.senderAccountNumber.trim(), transactionId: dto.transactionId.trim(), paymentDate: new Date(dto.paymentDate),
        proofImageUrl: dto.proofImageUrl.trim(), notes: dto.notes?.trim() || null, status: SecurityDepositStatus.PENDING,
      }));
      await this.audit.record({ actorUserId: agentId, targetUserId: agentId, action: 'SECURITY_DEPOSIT_PAYMENT_SUBMITTED', module: 'security_deposits', description: `Agent submitted security deposit payment #${saved.id}`, newValues: { paymentId: saved.id, amount: saved.amount, transactionId: saved.transactionId } });
      return saved;
    } catch (error) {
      if ((error as { code?: string })?.code === '23505') throw new ConflictException('This transaction ID has already been submitted');
      throw error;
    }
  }

  async listAdmin(filters: { status?: string; agentId?: number; categoryId?: number; paymentMethodId?: number; search?: string; from?: string; to?: string }) {
    const qb = this.payments.createQueryBuilder('p').leftJoin(User, 'u', 'u.id = p.agentId').addSelect(['u.fullName', 'u.email', 'u.phone']);
    if (filters.status) qb.andWhere('p.status = :status', { status: filters.status });
    if (filters.agentId) qb.andWhere('p.agentId = :agentId', { agentId: filters.agentId });
    if (filters.categoryId) qb.andWhere('p.categoryId = :categoryId', { categoryId: filters.categoryId });
    if (filters.paymentMethodId) qb.andWhere('p.paymentMethodId = :methodId', { methodId: filters.paymentMethodId });
    if (filters.from) qb.andWhere('p.createdAt >= :from', { from: filters.from });
    if (filters.to) qb.andWhere('p.createdAt <= :to', { to: filters.to });
    if (filters.search) qb.andWhere('(p.transactionId ILIKE :s OR p.senderAccountNumber ILIKE :s OR u.fullName ILIKE :s OR u.email ILIKE :s)', { s: `%${filters.search}%` });
    const [items, total] = await qb.orderBy('p.createdAt', 'DESC').getManyAndCount();
    const totals = await this.payments.createQueryBuilder('p').select('p.status', 'status').addSelect('COUNT(*)', 'count').addSelect('COALESCE(SUM(p.amount),0)', 'amount').groupBy('p.status').getRawMany();
    const categoryTotals = await this.payments.createQueryBuilder('p').select('p.categoryId', 'categoryId').addSelect('p.categoryName', 'categoryName').addSelect('p.categoryTier', 'categoryTier').addSelect('p.status', 'status').addSelect('COUNT(*)', 'count').addSelect('COALESCE(SUM(p.amount),0)', 'amount').groupBy('p.categoryId').addGroupBy('p.categoryName').addGroupBy('p.categoryTier').addGroupBy('p.status').getRawMany();
    const agents = items.length ? await this.users.findByIds([...new Set(items.map(p => p.agentId))]) : [];
    const agentMap = new Map(agents.map(a => [a.id, { id: a.id, fullName: a.fullName, email: a.email, phone: a.phone }]));
    return { items: items.map(p => ({ ...p, agent: agentMap.get(p.agentId) ?? null })), total, totals, categoryTotals };
  }

  async getAdminPayment(id: number) {
    const payment = await this.payments.findOne({ where: { id } });
    if (!payment) throw new NotFoundException('Security deposit payment not found');
    const agent = await this.users.findOne({ where: { id: payment.agentId }, withDeleted: true });
    return {
      ...payment,
      agent: agent
        ? { id: agent.id, fullName: agent.fullName, email: agent.email, phone: agent.phone }
        : null,
    };
  }

  private async getHeldAdminCashIn(manager: import('typeorm').EntityManager, agentId: number): Promise<Decimal> {
    const repo = manager.getRepository?.(MfsTransaction);
    if (!repo || typeof repo.createQueryBuilder !== 'function') {
      return new Decimal(0);
    }
    const raw = await repo
      .createQueryBuilder('tx')
      .select('COALESCE(SUM(CASE WHEN tx.transactionType = :cashIn THEN tx.amount ELSE 0 END), 0)', 'cashInTotal')
      .addSelect('COALESCE(SUM(CASE WHEN tx.transactionType = :cashOut THEN tx.amount ELSE 0 END), 0)', 'cashOutTotal')
      .where('tx.agentId = :agentId', { agentId })
      .andWhere('(tx.isAdminCashOperationRequest = true OR (tx.paymentMethodId IS NULL AND tx.performedById IS NOT NULL))')
      .andWhere("tx.transactionCode NOT LIKE 'SD-%'")
      .andWhere("tx.transactionCode NOT LIKE 'SDR-%'")
      .andWhere('tx.status = :completed', { completed: MfsTransactionStatus.COMPLETED })
      .setParameters({ cashIn: MfsTransactionType.CASH_IN, cashOut: MfsTransactionType.CASH_OUT })
      .getRawOne<{ cashInTotal: string; cashOutTotal: string }>();
    return Decimal.max(0, new Decimal(raw?.cashInTotal ?? 0).minus(raw?.cashOutTotal ?? 0));
  }

  async agentReturnContext(agentId: number) {
    const agent = await this.users.findOne({ where: { id: agentId, deletedAt: IsNull() } });
    if (!agent) throw new NotFoundException('Agent not found');
    const [requests, balance, heldAdminCashIn] = await Promise.all([
      this.dataSource.getRepository(SecurityDepositReturn).find({ where: { agentId }, order: { createdAt: 'DESC', id: 'DESC' } }),
      this.dataSource.getRepository(AgentBalance).findOne({ where: { agentId } }),
      this.getHeldAdminCashIn(this.dataSource.manager ?? (this.dataSource as unknown as import('typeorm').EntityManager), agentId),
    ]);
    const pending = requests.filter(request => request.status === SecurityDepositReturnStatus.PENDING)
      .reduce((total, request) => total.plus(request.amount), new Decimal(0));
    const deposit = new Decimal(agent.securityDepositAmount ?? 0);
    const balanceAvailable = Decimal.max(0, new Decimal(balance?.balance ?? 0));
    const securityDepositApproved = Boolean(agent.securityDepositApprovedAt && deposit.gt(0));
    return {
      securityDepositAmount: deposit.toFixed(2),
      securityDepositApproved,
      availableBalance: new Decimal(balance?.balance ?? 0).toFixed(2),
      heldAdminCashIn: heldAdminCashIn.toFixed(2),
      pendingReturnAmount: pending.toFixed(2),
      availableForReturn: securityDepositApproved
        ? Decimal.max(0, Decimal.min(deposit, balanceAvailable).minus(heldAdminCashIn).minus(pending)).toFixed(2)
        : '0.00',
      requests,
    };
  }

  async requestReturn(agentId: number, dto: CreateSecurityDepositReturnDto, now = new Date()) {
    const key = dto.idempotencyKey?.trim() || null;
    if (key) {
      const existing = await this.dataSource.getRepository(SecurityDepositReturn).findOne({ where: { idempotencyKey: key } });
      if (existing) {
        if (existing.agentId === agentId) return existing;
        throw new ConflictException('Idempotency key is already in use');
      }
    }
    const result = await this.dataSource.transaction(async manager => {
      const userRepo = manager.getRepository(User);
      const agent = await userRepo.createQueryBuilder('u').setLock('pessimistic_write')
        .where('u.id = :id', { id: agentId }).andWhere('u.deletedAt IS NULL').getOne();
      if (!agent) throw new NotFoundException('Agent not found');
      if (!agent.securityDepositApprovedAt || !agent.securityDepositAmount || new Decimal(agent.securityDepositAmount).lte(0)) {
        throw new BadRequestException('There is no approved security deposit available for return');
      }
      const [requests, balance, heldAdminCashIn] = await Promise.all([
        manager.getRepository(SecurityDepositReturn).find({ where: { agentId, status: SecurityDepositReturnStatus.PENDING } }),
        manager.getRepository(AgentBalance).findOne({ where: { agentId } }),
        this.getHeldAdminCashIn(manager, agentId),
      ]);
      const pending = requests.reduce((total, request) => total.plus(request.amount), new Decimal(0));
      const balanceAvailable = Decimal.max(0, new Decimal(balance?.balance ?? 0));
      const available = Decimal.max(0, Decimal.min(new Decimal(agent.securityDepositAmount), balanceAvailable).minus(heldAdminCashIn).minus(pending));
      const amount = new Decimal(dto.amount);
      if (!amount.isFinite() || amount.lte(0) || amount.decimalPlaces() > 2) throw new BadRequestException('Enter a valid return amount');
      if (amount.gt(available)) throw new BadRequestException(`Requested amount exceeds security deposit available for return (৳${available.toFixed(2)})`);
      const paymentAccount = await manager.getRepository(AgentPaymentAccount).findOne({
        where: { id: dto.paymentAccountId, agentId, isActive: true, deletedAt: IsNull() },
      });
      if (!paymentAccount) throw new BadRequestException('Select one of your active saved payment accounts');
      const paymentMethod = (paymentAccount.methodType === 'BANK' ? paymentAccount.bankName || 'Bank' : paymentAccount.providerName || 'Mobile banking').slice(0, 50);
      const accountDetails = [
        paymentAccount.accountHolderName,
        paymentAccount.accountNumber,
        paymentAccount.accountOwnership === 'PERSONAL' ? 'Personal' : 'Agent',
        paymentAccount.methodType === 'BANK' ? paymentAccount.bankAccountType : null,
        paymentAccount.methodType === 'BANK' ? paymentAccount.branchName : null,
      ].filter(Boolean).join(' · ');
      return manager.getRepository(SecurityDepositReturn).save(manager.getRepository(SecurityDepositReturn).create({
        agentId, amount: amount.toFixed(2), paymentMethod, accountDetails,
        status: SecurityDepositReturnStatus.PENDING, idempotencyKey: key, requestDate: now,
      }));
    });
    await this.audit.record({ actorUserId: agentId, targetUserId: agentId, action: 'SECURITY_DEPOSIT_RETURN_REQUESTED', module: 'security_deposits', description: `Requested return of security deposit #${result.id} for ৳${result.amount}`, newValues: { requestId: result.id, amount: result.amount, paymentMethod: result.paymentMethod } });
    return result;
  }

  async listAgentReturns(agentId: number) {
    return this.dataSource.getRepository(SecurityDepositReturn).find({ where: { agentId }, order: { createdAt: 'DESC', id: 'DESC' } });
  }

  async listAdminReturns(status?: SecurityDepositReturnStatus) {
    const qb = this.dataSource.getRepository(SecurityDepositReturn).createQueryBuilder('r')
      .leftJoinAndSelect('r.agent', 'agent').orderBy('r.createdAt', 'DESC').addOrderBy('r.id', 'DESC');
    if (status) qb.andWhere('r.status = :status', { status });
    return qb.getMany();
  }

  async listAdminDepositBalances() {
    const agents = await this.users.createQueryBuilder('u').innerJoinAndSelect('u.role', 'role')
      .where('u.deletedAt IS NULL').andWhere('role.name IN (:...roles)', { roles: ['AGENT', 'STAR'] })
      .andWhere('u.securityDepositAmount IS NOT NULL').orderBy('u.fullName', 'ASC')
      .select(['u.id', 'u.fullName', 'u.email', 'u.phone', 'u.agentCategory', 'u.securityDepositAmount', 'u.securityDepositApprovedAt'])
      .getMany();
    const balances = agents.length
      ? await this.dataSource.getRepository(AgentBalance).find({
          where: { agentId: In(agents.map(agent => agent.id)) },
        })
      : [];
    const availableByAgent = new Map(balances.map(balance => [balance.agentId, balance.balance]));
    return agents.map(agent => ({
      ...agent,
      availableBalance: availableByAgent.get(agent.id) ?? '0.00',
    }));
  }

  async reviewReturn(admin: AuthenticatedUser, id: number, decision: 'approve' | 'reject', remarks?: string) {
    const updated = await this.dataSource.transaction(async manager => {
      const repo = manager.getRepository(SecurityDepositReturn);
      const request = await repo.createQueryBuilder('r').setLock('pessimistic_write').where('r.id = :id', { id }).getOne();
      if (!request) throw new NotFoundException('Security deposit return request not found');
      if (request.status !== SecurityDepositReturnStatus.PENDING) throw new ConflictException('Security deposit return request has already been reviewed');
      if (decision === 'reject' && !remarks?.trim()) throw new BadRequestException('Rejection reason is required');
      if (decision === 'approve') {
        const users = manager.getRepository(User);
        const agent = await users.createQueryBuilder('u').setLock('pessimistic_write').where('u.id = :id', { id: request.agentId }).getOne();
        if (!agent) throw new NotFoundException('Agent not found');
        const balance = new Decimal(agent.securityDepositAmount ?? 0);
        const amount = new Decimal(request.amount);
        const [agentBalance, heldAdminCashIn] = await Promise.all([
          manager.getRepository(AgentBalance).findOne({ where: { agentId: request.agentId } }),
          this.getHeldAdminCashIn(manager, request.agentId),
        ]);
        const availableAgentBalance = agentBalance
          ? Decimal.max(0, new Decimal(agentBalance.balance ?? 0))
          : balance;
        const maxReturnable = Decimal.max(0, Decimal.min(balance, availableAgentBalance).minus(heldAdminCashIn));
        if (amount.gt(maxReturnable)) {
          throw new ConflictException('Security deposit return cannot be approved while agent holds active Admin Cash-in funds or balance changed');
        }
        agent.securityDepositAmount = balance.minus(amount).toFixed(2);
        if (new Decimal(agent.securityDepositAmount).lte(0)) agent.securityDepositApprovedAt = null;
        await users.save(agent);
        const now = new Date();
        await this.recordDepositBalanceMovement(manager, {
          agentId: request.agentId,
          amount: amount.toFixed(2),
          direction: 'DEBIT',
          transactionCode: `SDR-${request.id}`,
          externalReferenceId: `SECURITY-DEPOSIT-RETURN-${request.id}`,
          idempotencyKey: `SECURITY-DEPOSIT-RETURN-${request.id}`,
          description: `Approved security deposit return #${request.id}`,
          adminId: admin.id,
        }, now);
        request.status = SecurityDepositReturnStatus.APPROVED;
      } else {
        request.status = SecurityDepositReturnStatus.REJECTED;
      }
      request.adminId = admin.id;
      request.processedDate = new Date();
      request.adminRemarks = remarks?.trim() || null;
      return repo.save(request);
    });
    await this.audit.record({ actorUserId: admin.id, targetUserId: updated.agentId, action: decision === 'approve' ? 'SECURITY_DEPOSIT_RETURN_APPROVED' : 'SECURITY_DEPOSIT_RETURN_REJECTED', module: 'security_deposits', description: `${decision === 'approve' ? 'Approved' : 'Rejected'} security deposit return #${id} for ৳${updated.amount}${updated.adminRemarks ? `: ${updated.adminRemarks}` : ''}`, newValues: { requestId: id, amount: updated.amount, status: updated.status, remarks: updated.adminRemarks } });
    return updated;
  }

  async review(admin: AuthenticatedUser, id: number, decision: 'approve' | 'reject', reason?: string) {
    const result = await this.dataSource.transaction(async manager => {
      const repo = manager.getRepository(SecurityDepositPayment);
      const users = manager.getRepository(User);
      const notifications = manager.getRepository(AgentNotification);
      const payment = await repo.createQueryBuilder('p').setLock('pessimistic_write').where('p.id = :id', { id }).getOne();
      if (!payment) throw new NotFoundException('Payment request not found');
      if (payment.status !== SecurityDepositStatus.PENDING) throw new ConflictException('Payment request has already been reviewed');
      const agent = await users.createQueryBuilder('u').setLock('pessimistic_write').where('u.id = :id', { id: payment.agentId }).getOne();
      if (!agent) throw new NotFoundException('Agent not found');
      let availableBalance: string | null = null;
      const wasAlreadyApproved = agent.securityDepositApprovedAt !== null;
      if (decision === 'approve') {
        payment.status = SecurityDepositStatus.APPROVED;
        agent.securityDepositAmount = new Decimal(agent.securityDepositAmount ?? 0).plus(payment.amount).toFixed(2);
        agent.securityDepositApprovedAt ??= new Date();
        agent.agentCategoryId = payment.categoryId;
        const categoryRepo = manager.getRepository(InvestmentPlan);
        const category = typeof categoryRepo?.findOne === 'function'
          ? await categoryRepo.findOne({ where: { id: payment.categoryId }, withDeleted: true })
          : null;
        const resolvedTier = category?.categoryTier ?? payment.categoryTier;
        if (resolvedTier === CategoryTier.A) {
          agent.agentCategory = AgentCategory.A;
        } else if (resolvedTier === CategoryTier.B) {
          agent.agentCategory = AgentCategory.B;
        }
        await users.save(agent);

      } else {
        if (!reason?.trim()) throw new BadRequestException('Rejection reason is required');
        payment.status = SecurityDepositStatus.REJECTED;
        payment.rejectionReason = reason.trim();
      }
      payment.reviewedBy = admin.id;
      payment.reviewedAt = new Date();
      const saved = await repo.save(payment);
      if (decision === 'approve') {
        const balanceMovement = await this.recordDepositBalanceMovement(manager, {
          agentId: agent.id,
          amount: saved.amount,
          direction: 'CREDIT',
          transactionCode: `SD-${saved.id}`,
          externalReferenceId: `SECURITY-DEPOSIT-${saved.id}`,
          idempotencyKey: `SECURITY-DEPOSIT-${saved.id}`,
          description: `Approved security deposit #${saved.id} credited to agent available balance`,
          adminId: admin.id,
          categoryId: saved.categoryId,
          categoryTier: saved.categoryTier,
          paymentMethodId: saved.paymentMethodId,
          senderAccountNumber: saved.senderAccountNumber,
          paymentScreenshotUrl: saved.proofImageUrl,
        }, saved.reviewedAt ?? new Date());
        availableBalance = balanceMovement.balanceAfter;
        if (!wasAlreadyApproved && this.referralsService) {
          await this.referralsService.activateRewardsForApprovedDeposit(
            manager,
            agent.id,
            saved.id,
            saved.reviewedAt ?? new Date(),
          );
        }
      }
      await notifications.save(notifications.create({ agentId: agent.id, mfsTransactionId: null, securityDepositPaymentId: saved.id, notificationType: `SECURITY_DEPOSIT_${decision.toUpperCase()}`, title: decision === 'approve' ? 'Security deposit approved' : 'Security deposit rejected', message: decision === 'approve' ? `Your ৳${payment.amount} deposit was added to available balance. Available balance: ৳${availableBalance}; security deposit limit: ৳${agent.securityDepositAmount}.` : `Your ৳${payment.amount} security deposit was rejected. Reason: ${reason}`, isRead: false }));
      return { payment: saved, agentId: agent.id };
    });

    // Keep audit persistence outside the approval transaction. AuditLogsService
    // uses its own repository/connection, and running it before commit can
    // interfere with TypeORM's transaction query runner in this workflow.
    await this.audit.record({ actorUserId: admin.id, targetUserId: result.agentId, action: decision === 'approve' ? 'SECURITY_DEPOSIT_APPROVED' : 'SECURITY_DEPOSIT_REJECTED', module: 'security_deposits', description: `${decision === 'approve' ? 'Approved' : 'Rejected'} security deposit payment #${id}${reason ? `: ${reason}` : ''}`, newValues: { paymentId: id, amount: result.payment.amount, status: result.payment.status, reason: reason ?? null } });

    return result.payment;
  }
}
