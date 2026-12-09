import { describe, expect, it, vi } from 'vitest';
import { AgentPaymentAccountsService } from './agent-payment-accounts.service.js';

describe('AgentPaymentAccountsService', () => {
  it('only lists the signed-in agent’s own payment accounts', async () => {
    const accounts = { find: vi.fn().mockResolvedValue([]) };
    const service = new AgentPaymentAccountsService(accounts as never, { record: vi.fn() } as never);

    await service.listMine(42);

    expect(accounts.find).toHaveBeenCalledWith({
      where: { agentId: 42, deletedAt: expect.anything() },
      order: { isActive: 'DESC', createdAt: 'DESC' },
    });
  });

  it('saves a mobile wallet under the authenticated agent and stores only a masked number in audit metadata', async () => {
    const accountRepo = {
      create: vi.fn((value) => value),
      save: vi.fn(async (value) => ({ id: 9, ...value })),
    };
    const audit = { record: vi.fn() };
    const service = new AgentPaymentAccountsService(accountRepo as never, audit as never);

    const result = await service.create(
      { id: 42 } as never,
      {
        methodType: 'MOBILE_BANKING',
        providerName: 'bKash',
        accountHolderName: 'Agent Name',
        accountNumber: '01712345678',
        accountOwnership: 'PERSONAL',
      },
      { ipAddress: null, userAgent: null },
    );

    expect(result).toMatchObject({ agentId: 42, methodType: 'MOBILE_BANKING', accountNumber: '01712345678', bankName: null });
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({
      newValues: expect.objectContaining({ accountNumberLast4: '5678' }),
    }));
    expect(JSON.stringify(audit.record.mock.calls)).not.toContain('01712345678');
  });
});
