import { describe, expect, it, vi } from 'vitest';
import { SecurityDepositStatus } from './entities/security-deposit-payment.entity.js';
import { SecurityDepositsService } from './security-deposits.service.js';

describe('SecurityDepositsService', () => {
  it('rejects a payment that does not match the fixed category amount', async () => {
    const save = vi.fn();
    const service = new SecurityDepositsService(
      { findOne: vi.fn() } as never,
      { findOne: vi.fn().mockResolvedValue({ id: 8, status: 'ACTIVE', securityDepositAmount: '10000.00' }) } as never,
      { findOne: vi.fn() } as never,
      { findOne: vi.fn().mockResolvedValue({ id: 5, agentCategoryId: 8, securityDepositApprovedAt: null }) } as never,
      {} as never,
      { record: vi.fn() } as never,
    );
    (service as unknown as { payments: { save: typeof save } }).payments.save = save;

    await expect(service.create(5, {
      amount: 9999, paymentMethodId: 2, senderAccountNumber: '01700000000',
      transactionId: 'TX-OUTSIDE-RANGE', paymentDate: '2026-12-09T00:00:00.000Z',
      proofImageUrl: 'https://images.example/proof.png',
    })).rejects.toThrow('Deposit amount must be exactly ৳10000.00');
    expect(save).not.toHaveBeenCalled();
  });

  it('accepts and snapshots the exact configured amount', async () => {
    const payment = {
      save: vi.fn(async (value) => value),
      create: vi.fn((value) => value),
    };
    const service = new SecurityDepositsService(
      payment as never,
      { findOne: vi.fn().mockResolvedValue({ id: 8, status: 'ACTIVE', securityDepositAmount: '10000.00' }) } as never,
      { findOne: vi.fn().mockResolvedValue({
        id: 2,
        methodName: 'bKash',
        accountHolderName: 'Company',
        accountNumber: '01700000000',
        accountType: 'Merchant',
        bankName: null,
        branchName: null,
        instructions: '',
        qrCodeUrl: null,
      }) } as never,
      { findOne: vi.fn().mockResolvedValue({ id: 5, agentCategoryId: 8, securityDepositApprovedAt: null }) } as never,
      {} as never,
      { record: vi.fn() } as never,
    );

    await service.create(5, {
      amount: 10000, paymentMethodId: 2, senderAccountNumber: '01700000000',
      transactionId: 'TX-EXACT-AMOUNT', paymentDate: '2026-12-09T00:00:00.000Z',
      proofImageUrl: 'https://images.example/proof.png',
    });

    expect(payment.create).toHaveBeenCalledWith(expect.objectContaining({
      amount: '10000.00',
      depositMinSnapshot: '10000.00',
      depositMaxSnapshot: '10000.00',
    }));
    expect(payment.save).toHaveBeenCalledOnce();
  });

  it('does not allow an already reviewed payment to be approved again', async () => {
    const alreadyApproved = { id: 12, status: SecurityDepositStatus.APPROVED };
    const paymentRepo = { createQueryBuilder: () => ({ setLock: () => ({ where: () => ({ getOne: vi.fn().mockResolvedValue(alreadyApproved) }) }) }) };
    const dataSource = { transaction: async (callback: (manager: unknown) => unknown) => callback({ getRepository: () => paymentRepo }) };
    const service = new SecurityDepositsService({} as never, {} as never, {} as never, {} as never, dataSource as never, { record: vi.fn() } as never);
    await expect(service.review({ id: 1 } as never, 12, 'approve')).rejects.toThrow('Payment request has already been reviewed');
  });
});
