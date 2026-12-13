import { describe, expect, it, vi } from 'vitest';
import { CategoryTier } from '../common/enums/category-tier.enum.js';
import { InvestmentPlansService } from './investment-plans.service.js';

const actor = {
  id: 1,
  email: 'admin@example.test',
  fullName: 'Admin',
  roleId: 1,
  roleName: 'ADMIN',
  permissions: [],
};

function createService() {
  const planRepo = {
    findOne: vi.fn().mockResolvedValue(null),
    create: vi.fn((value) => value),
    save: vi.fn(async (value) => ({ id: 10, ...value })),
  };
  const auditLogsService = { record: vi.fn() };
  const countQuery = {
    innerJoin: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    andWhere: vi.fn().mockReturnThis(),
    getCount: vi.fn().mockResolvedValue(3),
  };
  const userRepo = { createQueryBuilder: vi.fn().mockReturnValue(countQuery) };
  return { service: new InvestmentPlansService(planRepo as never, userRepo as never, auditLogsService as never), planRepo, userRepo, countQuery };
}

const requiredFields = {
  name: 'Test category',
  shortDescription: 'Short description',
  fullDescription: 'Full description',
  minAmount: 100,
  maxAmount: 50000,
  securityDepositAmount: 100,
};

describe('InvestmentPlansService commission rules', () => {
  it('returns the exact assigned agent count for category details', async () => {
    const { service, planRepo, countQuery } = createService();
    planRepo.findOne.mockResolvedValue({ id: 10, fullDescription: 'Category details', description: 'Details' });

    const category = await service.findOneAdmin(10);

    expect(category.agentCount).toBe(3);
    expect(countQuery.where).toHaveBeenCalledWith('user.agentCategoryId = :categoryId', { categoryId: 10 });
  });

  it('stores Tier A daily commission and disables MFS rates', async () => {
    const { service, planRepo } = createService();

    await service.create(actor as never, {
      ...requiredFields,
      categoryTier: CategoryTier.A,
      dailyCommissionRate: 1.25,
      securityDepositAmount: 12500,
    }, { ipAddress: null, userAgent: null });

    expect(planRepo.create).toHaveBeenCalledWith(expect.objectContaining({
      categoryTier: CategoryTier.A,
      dailyCommissionRate: '1.25',
      cashInRate: '0.00',
      cashOutRate: '0.00',
      securityDepositAmount: '12500.00',
    }));
  });

  it('keeps Tier B cash-in and cash-out commission rates separate', async () => {
    const { service, planRepo } = createService();

    await service.create(actor as never, {
      ...requiredFields,
      categoryTier: CategoryTier.B,
      cashInRate: 1.5,
      cashOutRate: 0.75,
    }, { ipAddress: null, userAgent: null });

    expect(planRepo.create).toHaveBeenCalledWith(expect.objectContaining({
      categoryTier: CategoryTier.B,
      dailyCommissionRate: '1.50',
      cashInRate: '1.50',
      cashOutRate: '0.75',
    }));
  });
});
