import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import {
  InvestmentStatus,
  PlanStatus,
} from '../common/enums/investment.enum.js';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface.js';
import { formatMoney, toDecimal } from '../common/utils/decimal.util.js';
import { CommissionSetting } from '../commissions/entities/commission-setting.entity.js';
import { InvestmentPlan } from '../investment-plans/entities/investment-plan.entity.js';
import { PaymentMethod } from '../payment-methods/entities/payment-method.entity.js';
import type { RequestMeta } from '../permissions/permissions.service.js';
import type { CreateInvestmentDto } from './dto/investment.dto.js';
import { Investment } from './entities/investment.entity.js';
import { RoleName } from '../common/enums/role-name.enum.js';
import { assertSecurityDepositApproved } from '../security-deposits/security-deposit-access.js';

@Injectable()
export class InvestmentsService {
  constructor(
    @InjectRepository(Investment)
    private readonly investmentRepo: Repository<Investment>,
    @InjectRepository(InvestmentPlan)
    private readonly planRepo: Repository<InvestmentPlan>,
    @InjectRepository(PaymentMethod)
    private readonly paymentMethodRepo: Repository<PaymentMethod>,
    @InjectRepository(CommissionSetting)
    private readonly commissionSettingRepo: Repository<CommissionSetting>,
    private readonly dataSource: DataSource,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  async create(
    actor: AuthenticatedUser,
    dto: CreateInvestmentDto,
    meta: RequestMeta,
  ) {
    if (actor.roleName === RoleName.AGENT || actor.roleName === RoleName.STAR) {
      await assertSecurityDepositApproved(this.dataSource, actor.id);
    }
    const plan = await this.planRepo.findOne({
      where: { id: dto.planId, status: PlanStatus.ACTIVE, deletedAt: IsNull() },
    });
    if (!plan) {
      throw new NotFoundException('Active investment plan not found');
    }

    const amountDec = toDecimal(dto.amount);
    if (
      amountDec.lt(toDecimal(plan.minAmount)) ||
      amountDec.gt(toDecimal(plan.maxAmount))
    ) {
      throw new BadRequestException(
        `Investment amount must be between ${plan.minAmount} and ${plan.maxAmount}`,
      );
    }

    const paymentMethod = await this.paymentMethodRepo.findOne({
      where: {
        id: dto.paymentMethodId,
        status: PlanStatus.ACTIVE,
        deletedAt: IsNull(),
      },
    });
    if (!paymentMethod) {
      throw new NotFoundException('Active payment method not found');
    }

    const trxId = dto.transactionId.trim();
    const existingTrx = await this.investmentRepo.findOne({
      where: { transactionId: trxId },
    });
    if (existingTrx) {
      throw new ConflictException('Transaction ID has already been submitted');
    }

    const today = new Date().toISOString().slice(0, 10);
    const agentRateSetting = await this.commissionSettingRepo
      .createQueryBuilder('cs')
      .where('cs.agentId = :agentId', { agentId: actor.id })
      .andWhere('cs.effectiveFrom <= :today', { today })
      .orderBy('cs.effectiveFrom', 'DESC')
      .addOrderBy('cs.id', 'DESC')
      .getOne();

    const effectiveRate =
      agentRateSetting?.dailyCommissionRate ?? plan.dailyCommissionRate;

    const created = this.investmentRepo.create({
      agentId: actor.id,
      planId: plan.id,
      paymentMethodId: paymentMethod.id,
      amount: formatMoney(amountDec),
      dailyCommissionRate: formatMoney(effectiveRate),
      transactionId: trxId,
      paymentScreenshotUrl: dto.paymentScreenshotUrl ?? null,
      notes: dto.notes ?? null,
      status: InvestmentStatus.PENDING,
    });

    const saved = await this.investmentRepo.save(created);

    await this.auditLogsService.record({
      actorUserId: actor.id,
      targetUserId: actor.id,
      action: 'INVESTMENT_SUBMITTED',
      module: 'investments',
      description: `Submitted investment request #${saved.id} for ${saved.amount}`,
      newValues: {
        id: saved.id,
        planId: plan.id,
        amount: saved.amount,
        transactionId: saved.transactionId,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return saved;
  }

  async findMyInvestments(
    agentId: number,
    options?: { page?: number; limit?: number; status?: InvestmentStatus },
  ) {
    const page = Math.max(1, options?.page ?? 1);
    const limit = Math.min(100, Math.max(1, options?.limit ?? 20));

    const qb = this.investmentRepo
      .createQueryBuilder('inv')
      .leftJoinAndSelect('inv.plan', 'plan')
      .leftJoinAndSelect('inv.paymentMethod', 'paymentMethod')
      .where('inv.agentId = :agentId', { agentId })
      .orderBy('inv.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    if (options?.status) {
      qb.andWhere('inv.status = :status', { status: options.status });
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
    status?: InvestmentStatus;
    search?: string;
  }) {
    const page = Math.max(1, options?.page ?? 1);
    const limit = Math.min(100, Math.max(1, options?.limit ?? 20));

    const qb = this.investmentRepo
      .createQueryBuilder('inv')
      .leftJoin('inv.agent', 'agent')
      .addSelect(['agent.id', 'agent.fullName', 'agent.email'])
      .leftJoinAndSelect('inv.plan', 'plan')
      .leftJoinAndSelect('inv.paymentMethod', 'paymentMethod')
      .orderBy('inv.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    if (options?.status) {
      qb.andWhere('inv.status = :status', { status: options.status });
    }
    if (options?.search) {
      qb.andWhere(
        '(inv.transactionId ILIKE :search OR agent.fullName ILIKE :search OR agent.email ILIKE :search)',
        { search: `%${options.search.trim()}%` },
      );
    }

    const [items, total] = await qb.getManyAndCount();
    return {
      items,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async approve(
    actor: AuthenticatedUser,
    investmentId: number,
    meta: RequestMeta,
  ) {
    const approved = await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(Investment);
      const inv = await repo
        .createQueryBuilder('inv')
        .setLock('pessimistic_write')
        .where('inv.id = :id', { id: investmentId })
        .getOne();

      if (!inv) {
        throw new NotFoundException('Investment request not found');
      }

      if (inv.status !== InvestmentStatus.PENDING) {
        throw new BadRequestException(
          `Cannot approve investment in ${inv.status} status`,
        );
      }

      const plan = await manager.getRepository(InvestmentPlan).findOne({
        where: { id: inv.planId },
      });

      const now = new Date();
      const durationDays = plan?.durationDays ?? 90;
      const expiresAt = new Date(
        now.getTime() + durationDays * 24 * 60 * 60 * 1000,
      );

      inv.status = InvestmentStatus.APPROVED;
      inv.approvedById = actor.id;
      inv.approvedAt = now;
      inv.commissionStartAt = now;
      inv.expiresAt = expiresAt;
      inv.rejectionReason = null;

      return repo.save(inv);
    });

    await this.auditLogsService.record({
      actorUserId: actor.id,
      targetUserId: approved.agentId,
      action: 'INVESTMENT_APPROVED',
      module: 'investments',
      description: `Approved investment #${approved.id} (${approved.amount})`,
      newValues: {
        id: approved.id,
        status: approved.status,
        commissionStartAt: approved.commissionStartAt,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return approved;
  }

  async reject(
    actor: AuthenticatedUser,
    investmentId: number,
    reason: string,
    meta: RequestMeta,
  ) {
    const rejected = await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(Investment);
      const inv = await repo
        .createQueryBuilder('inv')
        .setLock('pessimistic_write')
        .where('inv.id = :id', { id: investmentId })
        .getOne();

      if (!inv) {
        throw new NotFoundException('Investment request not found');
      }

      if (inv.status !== InvestmentStatus.PENDING) {
        throw new BadRequestException(
          `Cannot reject investment in ${inv.status} status`,
        );
      }

      inv.status = InvestmentStatus.REJECTED;
      inv.approvedById = actor.id;
      inv.approvedAt = new Date();
      inv.rejectionReason = reason.trim();

      return repo.save(inv);
    });

    await this.auditLogsService.record({
      actorUserId: actor.id,
      targetUserId: rejected.agentId,
      action: 'INVESTMENT_REJECTED',
      module: 'investments',
      description: `Rejected investment #${rejected.id}: ${rejected.rejectionReason}`,
      newValues: {
        id: rejected.id,
        status: rejected.status,
        rejectionReason: rejected.rejectionReason,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return rejected;
  }

  async cancelByAgent(
    actor: AuthenticatedUser,
    investmentId: number,
    meta: RequestMeta,
  ) {
    const inv = await this.investmentRepo.findOne({
      where: { id: investmentId },
    });
    if (!inv) {
      throw new NotFoundException('Investment request not found');
    }
    if (inv.agentId !== actor.id) {
      throw new ForbiddenException('You can only cancel your own investments');
    }
    if (inv.status !== InvestmentStatus.PENDING) {
      throw new BadRequestException('Only PENDING investments can be cancelled');
    }

    inv.status = InvestmentStatus.CANCELLED;
    const saved = await this.investmentRepo.save(inv);

    await this.auditLogsService.record({
      actorUserId: actor.id,
      targetUserId: actor.id,
      action: 'INVESTMENT_CANCELLED',
      module: 'investments',
      description: `Agent cancelled pending investment #${saved.id}`,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return saved;
  }
}
