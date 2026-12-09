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
  return { service: new InvestmentPlansService(planRepo as never, auditLogsService as never), planRepo };
}

const requiredFields = {
  name: 'Test category',
  shortDescription: 'Short description',
  fullDescription: 'Full description',
  minAmount: 100,
  maxAmount: 50000,
};

describe('InvestmentPlansService commission rules', () => {
  it('stores Tier A daily commission and disables MFS rates', async () => {
    const { service, planRepo } = createService();

    await service.create(actor as never, {
      ...requiredFields,
      categoryTier: CategoryTier.A,
      dailyCommissionRate: 1.25,
    }, { ipAddress: null, userAgent: null });

    expect(planRepo.create).toHaveBeenCalledWith(expect.objectContaining({
      categoryTier: CategoryTier.A,
      dailyCommissionRate: '1.25',
      cashInRate: '0.00',
      cashOutRate: '0.00',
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
