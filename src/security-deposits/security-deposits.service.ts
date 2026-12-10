import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Decimal } from 'decimal.js';
import { DataSource, IsNull, Repository } from 'typeorm';
import { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import { PlanStatus } from '../common/enums/investment.enum.js';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface.js';
import { InvestmentPlan } from '../investment-plans/entities/investment-plan.entity.js';
import { PaymentMethod } from '../payment-methods/entities/payment-method.entity.js';
import { AgentPaymentAccount } from '../agent-payment-accounts/agent-payment-accounts.entity.js';
import { User } from '../users/entities/user.entity.js';
import { AgentNotification } from '../mfs-commissions/entities/agent-notification.entity.js';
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
  ) {}

  async agentContext(agentId: number) {
    const agent = await this.users.findOne({ where: { id: agentId, deletedAt: IsNull() } });
    if (!agent || !agent.agentCategoryId) throw new NotFoundException('Agent category not found');
    const category = await this.plans.findOne({ where: { id: agent.agentCategoryId, deletedAt: IsNull() } });
    if (!category) throw new NotFoundException('Agent category not found');
    const [methods, history] = await Promise.all([
      this.paymentMethods.find({ where: { status: PlanStatus.ACTIVE, deletedAt: IsNull() }, order: { createdAt: 'DESC' } }),
      this.payments.find({ where: { agentId }, order: { createdAt: 'DESC' } }),
    ]);
    return { category: { id: category.id, name: category.name, categoryTier: category.categoryTier, description: category.fullDescription || category.description, securityDepositAmount: category.securityDepositAmount, dailyCommissionRate: category.dailyCommissionRate, cashInRate: category.cashInRate, cashOutRate: category.cashOutRate }, approved: agent.securityDepositApprovedAt !== null, securityDepositAmount: agent.securityDepositAmount, paymentMethods: methods, history };
  }

  async create(agentId: number, dto: CreateSecurityDepositPaymentDto) {
    const agent = await this.users.findOne({ where: { id: agentId, deletedAt: IsNull() } });
    if (!agent?.agentCategoryId) throw new NotFoundException('Agent category not found');
    if (agent.securityDepositApprovedAt) throw new ConflictException('Security deposit is already approved');
    const category = await this.plans.findOne({ where: { id: agent.agentCategoryId, status: PlanStatus.ACTIVE, deletedAt: IsNull() } });
    if (!category) throw new BadRequestException('Selected category is not active');
    const amount = new Decimal(dto.amount);
    const requiredAmount = new Decimal(category.securityDepositAmount ?? 0);
    if (requiredAmount.lte(0)) throw new BadRequestException('The security deposit amount is not configured for this category');
    if (!amount.eq(requiredAmount)) {
      throw new BadRequestException(`Deposit amount must be exactly ৳${requiredAmount.toFixed(2)}`);
    }
    const method = await this.paymentMethods.findOne({ where: { id: dto.paymentMethodId, status: PlanStatus.ACTIVE, deletedAt: IsNull() } });
    if (!method) throw new BadRequestException('Select an active company payment method');
    try {
      const saved = await this.payments.save(this.payments.create({
        agentId, categoryId: category.id, categoryName: category.name, categoryTier: category.categoryTier,
        depositMinSnapshot: category.securityDepositAmount, depositMaxSnapshot: category.securityDepositAmount,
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

  async agentReturnContext(agentId: number) {
    const agent = await this.users.findOne({ where: { id: agentId, deletedAt: IsNull() } });
    if (!agent) throw new NotFoundException('Agent not found');
    const requests = await this.dataSource.getRepository(SecurityDepositReturn).find({ where: { agentId }, order: { createdAt: 'DESC', id: 'DESC' } });
    const pending = requests.filter(request => request.status === SecurityDepositReturnStatus.PENDING)
      .reduce((total, request) => total.plus(request.amount), new Decimal(0));
    const deposit = new Decimal(agent.securityDepositAmount ?? 0);
    return {
      securityDepositAmount: deposit.toFixed(2),
      pendingReturnAmount: pending.toFixed(2),
      availableForReturn: Decimal.max(0, deposit.minus(pending)).toFixed(2),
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
      const requests = await manager.getRepository(SecurityDepositReturn).find({ where: { agentId, status: SecurityDepositReturnStatus.PENDING } });
      const pending = requests.reduce((total, request) => total.plus(request.amount), new Decimal(0));
      const available = new Decimal(agent.securityDepositAmount).minus(pending);
      const amount = new Decimal(dto.amount);
      if (!amount.isFinite() || amount.lte(0) || amount.decimalPlaces() > 2) throw new BadRequestException('Enter a valid return amount');
      if (amount.gt(available)) throw new BadRequestException(`Requested amount exceeds security deposit available for return (৳${available.toFixed(2)})`);
      const paymentAccount = await manager.getRepository(AgentPaymentAccount).findOne({
        where: { id: dto.paymentAccountId, agentId, isActive: true, deletedAt: IsNull() },
      });
      if (!paymentAccount) throw new BadRequestException('Select one of your active saved payment accounts');
      const paymentMethod = paymentAccount.methodType === 'BANK' ? paymentAccount.bankName || 'Bank' : paymentAccount.providerName || 'Mobile banking';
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
    return this.users.createQueryBuilder('u').innerJoinAndSelect('u.role', 'role')
      .where('u.deletedAt IS NULL').andWhere('role.name IN (:...roles)', { roles: ['AGENT', 'STAR'] })
      .andWhere('u.securityDepositAmount IS NOT NULL').orderBy('u.fullName', 'ASC')
      .select(['u.id', 'u.fullName', 'u.email', 'u.phone', 'u.agentCategory', 'u.securityDepositAmount', 'u.securityDepositApprovedAt'])
      .getMany();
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
        if (amount.gt(balance)) throw new ConflictException('Security deposit balance changed; this request cannot be paid');
        agent.securityDepositAmount = balance.minus(amount).toFixed(2);
        if (new Decimal(agent.securityDepositAmount).lte(0)) agent.securityDepositApprovedAt = null;
        await users.save(agent);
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
      if (decision === 'approve') {
        if (agent.securityDepositApprovedAt) throw new ConflictException('Agent security deposit is already approved');
        payment.status = SecurityDepositStatus.APPROVED;
        agent.securityDepositAmount = payment.amount;
        agent.securityDepositApprovedAt = new Date();
        agent.agentCategoryId = payment.categoryId;
        await users.save(agent);

      } else {
        if (!reason?.trim()) throw new BadRequestException('Rejection reason is required');
        payment.status = SecurityDepositStatus.REJECTED;
        payment.rejectionReason = reason.trim();
      }
      payment.reviewedBy = admin.id;
      payment.reviewedAt = new Date();
      const saved = await repo.save(payment);
      await notifications.save(notifications.create({ agentId: agent.id, mfsTransactionId: null, securityDepositPaymentId: saved.id, notificationType: `SECURITY_DEPOSIT_${decision.toUpperCase()}`, title: decision === 'approve' ? 'Security deposit approved' : 'Security deposit rejected', message: decision === 'approve' ? `Your ৳${payment.amount} security deposit was recorded. Agent services are now available.` : `Your ৳${payment.amount} security deposit was rejected. Reason: ${reason}`, isRead: false }));
      return { payment: saved, agentId: agent.id };
    });

    // Keep audit persistence outside the approval transaction. AuditLogsService
    // uses its own repository/connection, and running it before commit can
    // interfere with TypeORM's transaction query runner in this workflow.
    await this.audit.record({ actorUserId: admin.id, targetUserId: result.agentId, action: decision === 'approve' ? 'SECURITY_DEPOSIT_APPROVED' : 'SECURITY_DEPOSIT_REJECTED', module: 'security_deposits', description: `${decision === 'approve' ? 'Approved' : 'Rejected'} security deposit payment #${id}${reason ? `: ${reason}` : ''}`, newValues: { paymentId: id, amount: result.payment.amount, status: result.payment.status, reason: reason ?? null } });

    return result.payment;
  }
}
