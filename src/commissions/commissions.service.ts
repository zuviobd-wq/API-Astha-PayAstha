import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Decimal } from 'decimal.js';
import { DataSource, IsNull, Repository } from 'typeorm';
import { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import {
  CommissionModelType,
  CommissionStatus,
  InvestmentStatus,
  LedgerEntryType,
  WithdrawalStatus,
  PlanStatus,
} from '../common/enums/investment.enum.js';
import { CategoryTier } from '../common/enums/category-tier.enum.js';
import { AgentCategory } from '../common/enums/agent-category.enum.js';
import { UserStatus } from '../common/enums/user-status.enum.js';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface.js';
import {
  calculateDailyCommission,
  formatMoney,
  toDecimal,
} from '../common/utils/decimal.util.js';
import { Investment } from '../investments/entities/investment.entity.js';
import { InvestmentPlan } from '../investment-plans/entities/investment-plan.entity.js';
import type { RequestMeta } from '../permissions/permissions.service.js';
import { User } from '../users/entities/user.entity.js';
import { Withdrawal } from '../withdrawals/entities/withdrawal.entity.js';
import type { UpsertCommissionSettingDto } from './dto/commission.dto.js';
import { CommissionLedger } from './entities/commission-ledger.entity.js';
import { CommissionSetting } from './entities/commission-setting.entity.js';
import { Commission } from './entities/commission.entity.js';

@Injectable()
export class CommissionsService {
  private readonly logger = new Logger(CommissionsService.name);

  constructor(
    @InjectRepository(Commission)
    private readonly commissionRepo: Repository<Commission>,
    @InjectRepository(CommissionSetting)
    private readonly settingRepo: Repository<CommissionSetting>,
    @InjectRepository(CommissionLedger)
    private readonly ledgerRepo: Repository<CommissionLedger>,
    @InjectRepository(Investment)
    private readonly investmentRepo: Repository<Investment>,
    @InjectRepository(Withdrawal)
    private readonly withdrawalRepo: Repository<Withdrawal>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly dataSource: DataSource,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  async getPublicCommissionHighlights() {
    const rows = await this.dataSource.query(`
      WITH eligible_commissions AS (
        SELECT c.agent_id, c.commission_amount AS amount
        FROM commissions c
        JOIN users u ON u.id = c.agent_id AND u.deleted_at IS NULL
        JOIN roles r ON r.id = u.role_id AND r.name IN ('AGENT', 'STAR')
        WHERE c.status IN ('AVAILABLE', 'WITHDRAWN')
        UNION ALL
        SELECT c.agent_id, c.commission_amount AS amount
        FROM transaction_commissions c
        JOIN users u ON u.id = c.agent_id AND u.deleted_at IS NULL
        JOIN roles r ON r.id = u.role_id AND r.name IN ('AGENT', 'STAR')
        WHERE c.status IN ('AVAILABLE', 'WITHDRAWN')
      ), agent_totals AS (
        SELECT agent_id, SUM(amount) AS total_amount, COUNT(*)::int AS commission_count
        FROM eligible_commissions
        GROUP BY agent_id
      )
      SELECT jsonb_build_object(
        'totalCommissionAmount', COALESCE((SELECT SUM(amount) FROM eligible_commissions), 0)::text,
        'commissionCount', COALESCE((SELECT COUNT(*) FROM eligible_commissions), 0)::int,
        'recipientCount', COALESCE((
          SELECT COUNT(*) FROM agent_totals totals
          JOIN users u ON u.id = totals.agent_id AND u.deleted_at IS NULL
          JOIN roles r ON r.id = u.role_id AND r.name IN ('AGENT', 'STAR')
        ), 0)::int,
        'agents', COALESCE((
          SELECT jsonb_agg(jsonb_build_object(
            'agentId', u.id,
            'agentName', 'Agent #' || u.id::text,
            'commissionAmount', totals.total_amount::text,
            'commissionCount', totals.commission_count
          ) ORDER BY totals.total_amount DESC, u.id ASC)
          FROM agent_totals totals
          JOIN users u ON u.id = totals.agent_id AND u.deleted_at IS NULL
          JOIN roles r ON r.id = u.role_id AND r.name IN ('AGENT', 'STAR')
        ), '[]'::jsonb)
      ) AS highlights
      FROM (SELECT 1) AS seed
    `) as Array<{ highlights: Record<string, unknown> }>;

    return rows[0]?.highlights ?? {
      totalCommissionAmount: '0',
      commissionCount: 0,
      recipientCount: 0,
      agents: [],
    };
  }

  @Cron(CronExpression.EVERY_DAY_AT_MIDNIGHT, { timeZone: 'Asia/Dhaka' })
  async handleDailyCommissionCron() {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());
    const lockRunner = this.dataSource.createQueryRunner();
    let lockAcquired = false;
    try {
      await lockRunner.connect();
      const [lock] = (await lockRunner.query(
        'SELECT pg_try_advisory_lock($1, $2) AS locked',
        [1700000003, 1],
      )) as Array<{ locked: boolean }>;
      if (!lock?.locked) {
        this.logger.debug(`Daily commission job for ${today} is already running on another instance`);
        return;
      }
      lockAcquired = true;

      const result = await this.generateDailyCommissions(today);
      this.logger.log(
        `Daily commission job for ${today}: generated=${result.generated}, skipped=${result.skipped}`,
      );
    } finally {
      try {
        if (lockAcquired) {
          await lockRunner.query('SELECT pg_advisory_unlock($1, $2)', [1700000003, 1]);
        }
      } finally {
        await lockRunner.release();
      }
    }
  }

  async generateDailyCommissions(targetDate?: string) {
    const commissionDate = targetDate ?? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());
    const now = new Date();

    const approvedInvestments = await this.investmentRepo
      .createQueryBuilder('inv')
      .where('inv.status = :status', { status: InvestmentStatus.APPROVED })
      .andWhere('(inv.expiresAt IS NULL OR inv.expiresAt > :now)', { now })
      .getMany();

    const categoryAAgents = await this.userRepo.find({
      where: { agentCategory: AgentCategory.A, status: UserStatus.ACTIVE },
      relations: { role: true },
    });

    let generated = 0;
    let skipped = 0;

    // Legacy investment commissions remain for users without an A/B category.
    // A and B agents use the new category-specific commission models below.
    const categoryAgentIds = new Set(
      (await this.userRepo.find({ where: [{ agentCategory: AgentCategory.A }, { agentCategory: AgentCategory.B }] }))
        .map((user) => user.id),
    );
    for (const inv of approvedInvestments.filter((item) => !categoryAgentIds.has(item.agentId))) {
      const created = await this.dataSource.transaction(async (manager) => {
        const commRepo = manager.getRepository(Commission);
        const existing = await commRepo.findOne({
          where: { investmentId: inv.id, commissionDate },
        });
        if (existing) {
          return false;
        }

        const setting = await manager
          .getRepository(CommissionSetting)
          .createQueryBuilder('cs')
          .where('cs.agentId = :agentId', { agentId: inv.agentId })
          .andWhere('cs.effectiveFrom <= :commissionDate', { commissionDate })
          .orderBy('cs.effectiveFrom', 'DESC')
          .addOrderBy('cs.id', 'DESC')
          .getOne();

        const rate = setting?.dailyCommissionRate ?? inv.dailyCommissionRate;
        const commissionAmount = calculateDailyCommission(inv.amount, rate);

        const savedCommission = await commRepo.save(
          commRepo.create({
            agentId: inv.agentId,
            investmentId: inv.id,
            commissionSource: 'INVESTMENT',
            investmentAmount: inv.amount,
            commissionPercentage: formatMoney(rate),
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
            .where('u.id = :id', { id: inv.agentId })
            .getOne();
        }
        const ledgerRepository = manager.getRepository(CommissionLedger);
        const latestLedger = await ledgerRepository
          .createQueryBuilder('cl')
          .setLock('pessimistic_write')
          .where('cl.agentId = :agentId', { agentId: inv.agentId })
          .andWhere('cl.commissionModel = :model', {
            model: CommissionModelType.FIXED,
          })
          .orderBy('cl.id', 'DESC')
          .getOne();

        const currentBalance = latestLedger
          ? toDecimal(latestLedger.balanceAfter)
          : new Decimal(0);
        const nextBalance = currentBalance.plus(toDecimal(commissionAmount));

        await ledgerRepository.save(
          ledgerRepository.create({
            agentId: inv.agentId,
            commissionModel: CommissionModelType.FIXED,
            entryType: LedgerEntryType.COMMISSION_CREDIT,
            amount: formatMoney(commissionAmount),
            balanceAfter: formatMoney(nextBalance),
            referenceType: 'COMMISSION',
            referenceId: savedCommission.id,
            description: `Daily commission (${rate}%) for investment #${inv.id} on ${commissionDate}`,
          }),
        );

        return true;
      });

      if (created) generated += 1;
      else skipped += 1;
    }

    for (const agent of categoryAAgents) {
      const created = await this.dataSource.transaction(async (manager) => {
        const agentRepo = manager.getRepository(User);
        const lockedAgent = await agentRepo.createQueryBuilder('agent')
          .setLock('pessimistic_write')
          .where('agent.id = :id', { id: agent.id })
          .getOne();
        if (
          !lockedAgent ||
          lockedAgent.status !== UserStatus.ACTIVE ||
          lockedAgent.agentCategory !== AgentCategory.A
        ) {
          return false;
        }

        const commRepo = manager.getRepository(Commission);
        const existing = await commRepo.findOne({
          where: { agentId: lockedAgent.id, commissionDate, commissionSource: 'SECURITY_DEPOSIT' },
        });
        if (existing) return false;

        if (!lockedAgent.securityDepositApprovedAt) return false;
        const deposit = toDecimal(lockedAgent.securityDepositAmount ?? 0);
        const category = lockedAgent.agentCategoryId
          ? await manager.getRepository(InvestmentPlan).findOne({ where: { id: lockedAgent.agentCategoryId, status: PlanStatus.ACTIVE, deletedAt: IsNull() } })
          : null;
        if (!category || category.categoryTier !== CategoryTier.A || deposit.lte(0)) return false;

        const rate = lockedAgent.customDailyCommissionRate ?? category.dailyCommissionRate;
        const commissionAmount = calculateDailyCommission(deposit, rate);
        const savedCommission = await commRepo.save(commRepo.create({
          agentId: lockedAgent.id,
          investmentId: null,
          investment: null,
          investmentAmount: formatMoney(deposit),
          commissionSource: 'SECURITY_DEPOSIT',
          commissionPercentage: formatMoney(rate),
          commissionAmount,
          commissionDate,
          status: CommissionStatus.AVAILABLE,
        }));

        const ledgerRepository = manager.getRepository(CommissionLedger);
        const latestLedger = await ledgerRepository.createQueryBuilder('cl')
          .setLock('pessimistic_write')
          .where('cl.agentId = :agentId', { agentId: lockedAgent.id })
          .andWhere('cl.commissionModel = :model', { model: CommissionModelType.FIXED })
          .orderBy('cl.id', 'DESC')
          .getOne();
        const nextBalance = toDecimal(latestLedger?.balanceAfter ?? 0).plus(toDecimal(commissionAmount));
        await ledgerRepository.save(ledgerRepository.create({
          agentId: lockedAgent.id,
          commissionModel: CommissionModelType.FIXED,
          entryType: LedgerEntryType.COMMISSION_CREDIT,
          amount: commissionAmount,
          balanceAfter: formatMoney(nextBalance),
          referenceType: 'COMMISSION',
          referenceId: savedCommission.id,
          description: `Daily security deposit commission (${formatMoney(rate)}%) on ৳${formatMoney(deposit)} for ${commissionDate}`,
        }));
        return true;
      });
      if (created) generated += 1;
      else skipped += 1;
    }

    return { commissionDate, generated, skipped };
  }

  async getAgentSummary(agentId: number) {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());

    const [
      approvedInvestments,
      latestSetting,
      latestLedger,
      commissions,
      withdrawals,
      agent,
    ] = await Promise.all([
      this.investmentRepo.find({
        where: { agentId, status: InvestmentStatus.APPROVED },
        order: { createdAt: 'DESC' },
      }),
      this.settingRepo
        .createQueryBuilder('cs')
        .where('cs.agentId = :agentId', { agentId })
        .andWhere('cs.effectiveFrom <= :today', { today })
        .orderBy('cs.effectiveFrom', 'DESC')
        .addOrderBy('cs.id', 'DESC')
        .getOne(),
      this.ledgerRepo.findOne({
        where: { agentId, commissionModel: CommissionModelType.FIXED },
        order: { id: 'DESC' },
      }),
      this.commissionRepo.find({ where: { agentId } }),
      this.withdrawalRepo.find({
        where: { agentId, commissionModel: CommissionModelType.FIXED },
      }),
      this.userRepo.findOne({ where: { id: agentId } }),
    ]);
    const agentCategory = agent?.agentCategoryId ? await this.dataSource.getRepository(InvestmentPlan).findOne({ where: { id: agent.agentCategoryId, deletedAt: IsNull() } }) : null;

    const totalInvestment = approvedInvestments.reduce(
      (sum, inv) => sum.plus(toDecimal(inv.amount)),
      new Decimal(0),
    );
    const securityDeposit = agent?.agentCategory === AgentCategory.A
      ? toDecimal(agent.securityDepositAmount ?? 0)
      : totalInvestment;

    const todaysCommission = commissions
      .filter((c) => c.commissionDate === today && c.status !== CommissionStatus.REVERSED)
      .reduce((sum, c) => sum.plus(toDecimal(c.commissionAmount)), new Decimal(0));

    const totalEarnedCommission = commissions
      .filter((c) => c.status !== CommissionStatus.REVERSED)
      .reduce((sum, c) => sum.plus(toDecimal(c.commissionAmount)), new Decimal(0));

    const pendingCommission = commissions
      .filter((c) => c.status === CommissionStatus.PENDING)
      .reduce((sum, c) => sum.plus(toDecimal(c.commissionAmount)), new Decimal(0));

    const totalWithdrawnCommission = withdrawals
      .filter(
        (w) =>
          w.status === WithdrawalStatus.APPROVED ||
          w.status === WithdrawalStatus.COMPLETED,
      )
      .reduce((sum, w) => sum.plus(toDecimal(w.amount)), new Decimal(0));

    const availableCommissionBalance = latestLedger
      ? toDecimal(latestLedger.balanceAfter)
      : new Decimal(0);

    const activeRate = agent?.agentCategory === AgentCategory.A
      ? (agent.customDailyCommissionRate ?? agentCategory?.dailyCommissionRate ?? '0.00')
      : latestSetting?.dailyCommissionRate ?? approvedInvestments[0]?.dailyCommissionRate ?? '0.00';

    return {
      totalInvestment: formatMoney(securityDeposit),
      dailyCommissionRate: formatMoney(activeRate),
      todaysCommission: formatMoney(todaysCommission),
      totalEarnedCommission: formatMoney(totalEarnedCommission),
      availableCommissionBalance: formatMoney(availableCommissionBalance),
      pendingCommission: formatMoney(pendingCommission),
      totalWithdrawnCommission: formatMoney(totalWithdrawnCommission),
    };
  }

  async findMyCommissions(
    agentId: number,
    options?: {
      page?: number;
      limit?: number;
      status?: CommissionStatus;
      dateFrom?: string;
      dateTo?: string;
      search?: string;
    },
  ) {
    const page = Math.max(1, options?.page ?? 1);
    const limit = Math.min(100, Math.max(1, options?.limit ?? 20));

    const qb = this.commissionRepo
      .createQueryBuilder('comm')
      .leftJoinAndSelect('comm.investment', 'investment')
      .leftJoinAndSelect('investment.plan', 'plan')
      .where('comm.agentId = :agentId', { agentId })
      .orderBy('comm.commissionDate', 'DESC')
      .addOrderBy('comm.id', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    if (options?.status) {
      qb.andWhere('comm.status = :status', { status: options.status });
    }
    if (options?.dateFrom) {
      qb.andWhere('comm.commissionDate >= :dateFrom', {
        dateFrom: options.dateFrom,
      });
    }
    if (options?.dateTo) {
      qb.andWhere('comm.commissionDate <= :dateTo', { dateTo: options.dateTo });
    }
    if (options?.search?.trim()) {
      qb.andWhere(
        '(plan.name ILIKE :search OR investment.transactionId ILIKE :search OR CAST(comm.commissionDate AS TEXT) ILIKE :search OR CAST(comm.commissionSource AS TEXT) ILIKE :search)',
        { search: `%${options.search.trim()}%` },
      );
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
    status?: CommissionStatus;
    agentId?: number;
    dateFrom?: string;
    dateTo?: string;
  }) {
    const page = Math.max(1, options?.page ?? 1);
    const limit = Math.min(100, Math.max(1, options?.limit ?? 20));

    const qb = this.commissionRepo
      .createQueryBuilder('comm')
      .leftJoin('comm.agent', 'agent')
      .addSelect(['agent.id', 'agent.fullName', 'agent.email'])
      .leftJoinAndSelect('comm.investment', 'investment')
      .orderBy('comm.commissionDate', 'DESC')
      .addOrderBy('comm.id', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    if (options?.status) {
      qb.andWhere('comm.status = :status', { status: options.status });
    }
    if (options?.agentId) {
      qb.andWhere('comm.agentId = :agentId', { agentId: options.agentId });
    }
    if (options?.dateFrom) qb.andWhere('comm.commissionDate >= :dateFrom', { dateFrom: options.dateFrom });
    if (options?.dateTo) qb.andWhere('comm.commissionDate <= :dateTo', { dateTo: options.dateTo });

    const [items, total] = await qb.getManyAndCount();
    return {
      items,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async setAgentCommissionRate(
    actor: AuthenticatedUser,
    dto: UpsertCommissionSettingDto,
    meta: RequestMeta,
  ) {
    const agent = await this.userRepo.findOne({ where: { id: dto.agentId } });
    if (!agent) {
      throw new NotFoundException('Target agent not found');
    }

    const setting = this.settingRepo.create({
      agentId: agent.id,
      dailyCommissionRate: formatMoney(dto.dailyCommissionRate),
      effectiveFrom: dto.effectiveFrom,
      setById: actor.id,
      notes: dto.notes ?? null,
    });
    const saved = await this.settingRepo.save(setting);

    await this.auditLogsService.record({
      actorUserId: actor.id,
      targetUserId: agent.id,
      action: 'COMMISSION_RATE_SET',
      module: 'commissions',
      description: `Set daily commission rate ${saved.dailyCommissionRate}% for ${agent.email} effective ${saved.effectiveFrom}`,
      newValues: {
        agentId: agent.id,
        dailyCommissionRate: saved.dailyCommissionRate,
        effectiveFrom: saved.effectiveFrom,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return saved;
  }

  async listCommissionSettings() {
    return this.settingRepo
      .createQueryBuilder('cs')
      .leftJoin('cs.agent', 'agent')
      .addSelect(['agent.id', 'agent.fullName', 'agent.email'])
      .orderBy('cs.effectiveFrom', 'DESC')
      .addOrderBy('cs.id', 'DESC')
      .getMany();
  }
}
