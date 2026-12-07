import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import { PlanStatus } from '../common/enums/investment.enum.js';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface.js';
import {
  calculateDailyCommission,
  formatMoney,
} from '../common/utils/decimal.util.js';
import type { RequestMeta } from '../permissions/permissions.service.js';
import type {
  CreateInvestmentPlanDto,
  UpdateInvestmentPlanDto,
} from './dto/investment-plan.dto.js';
import { InvestmentPlan } from './entities/investment-plan.entity.js';

@Injectable()
export class InvestmentPlansService {
  constructor(
    @InjectRepository(InvestmentPlan)
    private readonly planRepo: Repository<InvestmentPlan>,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  private serializePlan(plan: InvestmentPlan) {
    return {
      ...plan,
      estimatedDailyCommission: calculateDailyCommission(
        plan.investmentAmount,
        plan.dailyCommissionRate,
      ),
    };
  }

  async findAllPublic() {
    const plans = await this.planRepo.find({
      where: { status: PlanStatus.ACTIVE, deletedAt: IsNull() },
      order: { investmentAmount: 'ASC' },
    });
    return plans.map((p) => this.serializePlan(p));
  }

  async findOnePublic(id: number) {
    const plan = await this.planRepo.findOne({
      where: { id, status: PlanStatus.ACTIVE, deletedAt: IsNull() },
    });
    if (!plan) {
      throw new NotFoundException('Active investment plan not found');
    }
    return this.serializePlan(plan);
  }

  async findAllAdmin() {
    const plans = await this.planRepo.find({
      where: { deletedAt: IsNull() },
      order: { createdAt: 'DESC' },
    });
    const activeCount = plans.filter((p) => p.status === PlanStatus.ACTIVE).length;
    return {
      items: plans.map((p) => this.serializePlan(p)),
      stats: {
        totalPlans: plans.length,
        activePlans: activeCount,
        inactivePlans: plans.length - activeCount,
      },
    };
  }

  private validateAmountBounds(
    minAmount: number,
    maxAmount: number,
    investmentAmount: number,
  ) {
    if (minAmount > maxAmount) {
      throw new BadRequestException(
        'Minimum amount cannot be greater than maximum amount',
      );
    }
    if (investmentAmount < minAmount || investmentAmount > maxAmount) {
      throw new BadRequestException(
        'Default investment amount must fall between minimum and maximum amounts',
      );
    }
  }

  async create(
    actor: AuthenticatedUser,
    dto: CreateInvestmentPlanDto,
    meta: RequestMeta,
  ) {
    this.validateAmountBounds(dto.minAmount, dto.maxAmount, dto.investmentAmount);

    const plan = this.planRepo.create({
      name: dto.name.trim(),
      investmentAmount: formatMoney(dto.investmentAmount),
      minAmount: formatMoney(dto.minAmount),
      maxAmount: formatMoney(dto.maxAmount),
      dailyCommissionRate: formatMoney(dto.dailyCommissionRate),
      durationDays: dto.durationDays,
      description: dto.description.trim(),
      termsAndConditions: dto.termsAndConditions.trim(),
      status: dto.status ?? PlanStatus.ACTIVE,
      createdById: actor.id,
      updatedById: actor.id,
    });

    const saved = await this.planRepo.save(plan);

    await this.auditLogsService.record({
      actorUserId: actor.id,
      action: 'INVESTMENT_PLAN_CREATED',
      module: 'investment_plans',
      description: `Created investment plan ${saved.name}`,
      newValues: {
        id: saved.id,
        name: saved.name,
        dailyCommissionRate: saved.dailyCommissionRate,
        status: saved.status,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return this.serializePlan(saved);
  }

  async update(
    actor: AuthenticatedUser,
    id: number,
    dto: UpdateInvestmentPlanDto,
    meta: RequestMeta,
  ) {
    const plan = await this.planRepo.findOne({
      where: { id, deletedAt: IsNull() },
    });
    if (!plan) {
      throw new NotFoundException('Investment plan not found');
    }

    const nextMin = dto.minAmount ?? Number(plan.minAmount);
    const nextMax = dto.maxAmount ?? Number(plan.maxAmount);
    const nextDefault = dto.investmentAmount ?? Number(plan.investmentAmount);
    this.validateAmountBounds(nextMin, nextMax, nextDefault);

    const oldValues = {
      name: plan.name,
      dailyCommissionRate: plan.dailyCommissionRate,
      status: plan.status,
    };

    if (dto.name !== undefined) plan.name = dto.name.trim();
    if (dto.investmentAmount !== undefined)
      plan.investmentAmount = formatMoney(dto.investmentAmount);
    if (dto.minAmount !== undefined) plan.minAmount = formatMoney(dto.minAmount);
    if (dto.maxAmount !== undefined) plan.maxAmount = formatMoney(dto.maxAmount);
    if (dto.dailyCommissionRate !== undefined)
      plan.dailyCommissionRate = formatMoney(dto.dailyCommissionRate);
    if (dto.durationDays !== undefined) plan.durationDays = dto.durationDays;
    if (dto.description !== undefined) plan.description = dto.description.trim();
    if (dto.termsAndConditions !== undefined)
      plan.termsAndConditions = dto.termsAndConditions.trim();
    if (dto.status !== undefined) plan.status = dto.status;

    plan.updatedById = actor.id;
    const saved = await this.planRepo.save(plan);

    await this.auditLogsService.record({
      actorUserId: actor.id,
      action: 'INVESTMENT_PLAN_UPDATED',
      module: 'investment_plans',
      description: `Updated investment plan #${saved.id} (${saved.name})`,
      oldValues,
      newValues: {
        name: saved.name,
        dailyCommissionRate: saved.dailyCommissionRate,
        status: saved.status,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return this.serializePlan(saved);
  }

  async updateStatus(
    actor: AuthenticatedUser,
    id: number,
    status: PlanStatus,
    meta: RequestMeta,
  ) {
    return this.update(actor, id, { status }, meta);
  }

  async remove(
    actor: AuthenticatedUser,
    id: number,
    meta: RequestMeta,
  ): Promise<{ id: number; deleted: boolean }> {
    const plan = await this.planRepo.findOne({
      where: { id, deletedAt: IsNull() },
    });
    if (!plan) {
      throw new NotFoundException('Investment plan not found');
    }

    plan.updatedById = actor.id;
    plan.status = PlanStatus.INACTIVE;
    await this.planRepo.save(plan);
    await this.planRepo.softDelete(plan.id);

    await this.auditLogsService.record({
      actorUserId: actor.id,
      action: 'INVESTMENT_PLAN_DELETED',
      module: 'investment_plans',
      description: `Deleted investment plan #${plan.id} (${plan.name})`,
      oldValues: { id: plan.id, name: plan.name },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return { id: plan.id, deleted: true };
  }
}
