import { describe, expect, it, vi } from 'vitest';
import { CategoryTier } from '../common/enums/category-tier.enum.js';
import { AgentCategory } from '../common/enums/agent-category.enum.js';
import { CommissionModelType, CommissionStatus, LedgerEntryType, PlanStatus } from '../common/enums/investment.enum.js';
import { UserStatus } from '../common/enums/user-status.enum.js';
import { CommissionsService } from './commissions.service.js';

describe('Category A security-deposit daily commissions', () => {
  it('runs the scheduled commission job on only one database-locked instance', async () => {
    const lockQuery = vi.fn()
      .mockResolvedValueOnce([{ locked: false }])
      .mockResolvedValueOnce([{ locked: true }])
      .mockResolvedValueOnce([]);
    const release = vi.fn();
    const dataSource = {
      createQueryRunner: () => ({ connect: vi.fn(), query: lockQuery, release }),
    };
    const service = new CommissionsService(
      {} as never, {} as never, {} as never, {} as never,
      {} as never, {} as never, dataSource as never, { record: vi.fn() } as never,
    );
    const generate = vi.spyOn(service, 'generateDailyCommissions')
      .mockResolvedValue({ generated: 0, skipped: 0 });

    await service.handleDailyCommissionCron();
    expect(generate).not.toHaveBeenCalled();
    await service.handleDailyCommissionCron();
    expect(generate).toHaveBeenCalledOnce();
    expect(lockQuery).toHaveBeenNthCalledWith(1, 'SELECT pg_try_advisory_lock($1, $2) AS locked', [1700000003, 1]);
    expect(lockQuery).toHaveBeenNthCalledWith(3, 'SELECT pg_advisory_unlock($1, $2)', [1700000003, 1]);
    expect(release).toHaveBeenCalledTimes(2);
  });

  it('credits the current balance once per date and snapshots future rate changes', async () => {
    const agent = { id: 7, agentCategory: AgentCategory.A, agentCategoryId: 4, securityDepositAmount: '25000.00', securityDepositApprovedAt: new Date('2026-12-08T00:00:00Z'), status: UserStatus.ACTIVE, role: { name: 'AGENT' } };
    const plan = { id: 4, categoryTier: CategoryTier.A, status: PlanStatus.ACTIVE, dailyCommissionRate: '1.00' };
    const history: Array<Record<string, unknown>> = [];
    const ledgerEntries: Array<Record<string, unknown>> = [];

    const userRepo = { find: vi.fn().mockResolvedValue([agent]) };
    const investmentRepo = { createQueryBuilder: () => ({ where: () => ({ andWhere: () => ({ getMany: vi.fn().mockResolvedValue([]) }) }) }) };
    const manager = {
      getRepository: (entity: { name: string }) => {
        if (entity.name === 'User') return { createQueryBuilder: () => ({ setLock: () => ({ where: () => ({ getOne: vi.fn().mockResolvedValue(agent) }) }) }) };
        if (entity.name === 'InvestmentPlan') return { findOne: vi.fn().mockResolvedValue(plan) };
        if (entity.name === 'AgentBalance') return { findOne: vi.fn().mockResolvedValue({ agentId: agent.id, balance: '25000.00' }) };
        if (entity.name === 'Commission') return {
          findOne: vi.fn(async ({ where }: { where: { commissionDate: string } }) => history.find((row) => row.commissionDate === where.commissionDate) ?? null),
          create: (value: Record<string, unknown>) => value,
          save: vi.fn(async (value: Record<string, unknown>) => { const row = { id: history.length + 1, ...value }; history.push(row); return row; }),
        };
        if (entity.name === 'CommissionLedger') return {
          createQueryBuilder: () => ({ setLock: () => ({ where: () => ({ andWhere: () => ({ orderBy: () => ({ getOne: vi.fn().mockResolvedValue(null) }) }) }) }) }),
          create: (value: Record<string, unknown>) => value,
          save: vi.fn(async (value: Record<string, unknown>) => { ledgerEntries.push(value); return value; }),
        };
        return {};
      },
    };
    const dataSource = {
      getRepository: () => ({ findOne: vi.fn().mockResolvedValue(plan) }),
      transaction: vi.fn(async (callback: (value: typeof manager) => unknown) => callback(manager)),
    };
    const service = new CommissionsService(
      {} as never, {} as never, {} as never, investmentRepo as never,
      {} as never, userRepo as never, dataSource as never, { record: vi.fn() } as never,
    );

    const firstDay = await service.generateDailyCommissions('2026-12-09');
    const duplicate = await service.generateDailyCommissions('2026-12-09');
    expect(firstDay.generated).toBe(1);
    expect(duplicate.generated).toBe(0);
    expect(duplicate.skipped).toBe(1);
    expect(history[0]).toMatchObject({
      investmentId: null,
      commissionSource: 'SECURITY_DEPOSIT',
      investmentAmount: '25000.00',
      commissionPercentage: '1.00',
      commissionAmount: '250.00',
      commissionDate: '2026-12-09',
      status: CommissionStatus.AVAILABLE,
    });
    expect(ledgerEntries[0]).toMatchObject({
      commissionModel: CommissionModelType.FIXED,
      entryType: LedgerEntryType.COMMISSION_CREDIT,
      amount: '250.00',
    });

    plan.dailyCommissionRate = '1.50';
    const nextDay = await service.generateDailyCommissions('2026-12-10');
    expect(nextDay.generated).toBe(1);
    expect(history[0].commissionPercentage).toBe('1.00');
    expect(history[1]).toMatchObject({ commissionPercentage: '1.50', commissionAmount: '375.00' });

    // Per-agent custom override takes precedence over category rate
    (agent as Record<string, unknown>).customDailyCommissionRate = '2.00';
    const customDay = await service.generateDailyCommissions('2026-12-11');
    expect(customDay.generated).toBe(1);
    expect(history[2]).toMatchObject({ commissionPercentage: '2.00', commissionAmount: '500.00' });
  });
});
