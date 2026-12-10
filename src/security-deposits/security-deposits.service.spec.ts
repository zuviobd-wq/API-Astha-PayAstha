import { describe, expect, it, vi } from 'vitest';
import { SecurityDepositPayment, SecurityDepositStatus } from './entities/security-deposit-payment.entity.js';
import { SecurityDepositsService } from './security-deposits.service.js';
import { User } from '../users/entities/user.entity.js';
import { AgentBalance } from '../mfs-commissions/entities/agent-balance.entity.js';
import { AgentBalanceLedger } from '../mfs-commissions/entities/agent-balance-ledger.entity.js';
import { MfsTransaction } from '../mfs-commissions/entities/mfs-transaction.entity.js';

describe('SecurityDepositsService', () => {
  it('rejects a non-positive deposit amount', async () => {
    const save = vi.fn();
    const service = new SecurityDepositsService(
      { findOne: vi.fn() } as never,
      { findOne: vi.fn().mockResolvedValue({ id: 8, status: 'ACTIVE' }) } as never,
      { findOne: vi.fn() } as never,
      { findOne: vi.fn().mockResolvedValue({ id: 5, agentCategoryId: 8, securityDepositApprovedAt: null }) } as never,
      {} as never,
      { record: vi.fn() } as never,
    );
    (service as unknown as { payments: { save: typeof save } }).payments.save = save;

    await expect(service.create(5, {
      amount: 0, paymentMethodId: 2, senderAccountNumber: '01700000000',
      transactionId: 'TX-ZERO-AMOUNT', paymentDate: '2026-12-09T00:00:00.000Z',
      proofImageUrl: 'https://images.example/proof.png',
    })).rejects.toThrow('Enter a valid positive security deposit amount');
    expect(save).not.toHaveBeenCalled();
  });

  it('rejects amounts beyond the security deposit balance precision', async () => {
    const service = new SecurityDepositsService(
      {} as never,
      { findOne: vi.fn().mockResolvedValue({ id: 8, status: 'ACTIVE' }) } as never,
      {} as never,
      { findOne: vi.fn().mockResolvedValue({ id: 5, agentCategoryId: 8, securityDepositApprovedAt: null }) } as never,
      {} as never,
      { record: vi.fn() } as never,
    );

    await expect(service.create(5, {
      amount: 1_000_000_000_000, paymentMethodId: 2, senderAccountNumber: '01700000000',
      transactionId: 'TX-OVERFLOW-AMOUNT', paymentDate: '2026-12-09T00:00:00.000Z',
      proofImageUrl: 'https://images.example/proof.png',
    })).rejects.toThrow('Enter a valid positive security deposit amount');
  });

  it('accepts an agent-entered amount and snapshots that amount', async () => {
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
      { findOne: vi.fn().mockResolvedValue({
        id: 5,
        agentCategoryId: 8,
        securityDepositAmount: '10000.00',
        securityDepositApprovedAt: new Date('2026-12-01T00:00:00.000Z'),
      }) } as never,
      {} as never,
      { record: vi.fn() } as never,
    );

    await service.create(5, {
      amount: 2500, paymentMethodId: 2, senderAccountNumber: '01700000000',
      transactionId: 'TX-TOP-UP', paymentDate: '2026-12-09T00:00:00.000Z',
      proofImageUrl: 'https://images.example/proof.png',
    });

    expect(payment.create).toHaveBeenCalledWith(expect.objectContaining({
      amount: '2500.00',
      depositMinSnapshot: '2500.00',
      depositMaxSnapshot: '2500.00',
    }));
    expect(payment.save).toHaveBeenCalledOnce();
  });

  it('adds an approved top-up to both the security deposit and agent available balance', async () => {
    const approvedAt = new Date('2026-12-01T00:00:00.000Z');
    const payment = {
      id: 12,
      agentId: 5,
      categoryId: 8,
      amount: '2500.00',
      status: SecurityDepositStatus.PENDING,
    };
    const agent = {
      id: 5,
      agentCategoryId: 8,
      securityDepositAmount: '10000.00',
      securityDepositApprovedAt: approvedAt,
    };
    const paymentQuery = {
      setLock: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      getOne: vi.fn().mockResolvedValue(payment),
    };
    const agentQuery = {
      setLock: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      getOne: vi.fn().mockResolvedValue(agent),
    };
    const payments = {
      createQueryBuilder: vi.fn().mockReturnValue(paymentQuery),
      save: vi.fn(async (value) => value),
    };
    const users = {
      createQueryBuilder: vi.fn().mockReturnValue(agentQuery),
      save: vi.fn(async (value) => value),
    };
    const notifications = {
      create: vi.fn((value) => value),
      save: vi.fn(async (value) => value),
    };
    const balance = { agentId: 5, balance: '1000.00', reservedBalance: '0.00' };
    const balances = {
      createQueryBuilder: vi.fn((alias?: string) => alias
        ? {
            setLock: vi.fn().mockReturnThis(),
            where: vi.fn().mockReturnThis(),
            getOne: vi.fn().mockResolvedValue(balance),
          }
        : {
            insert: vi.fn().mockReturnThis(),
            values: vi.fn().mockReturnThis(),
            orIgnore: vi.fn().mockReturnThis(),
            execute: vi.fn(),
          }),
      save: vi.fn(async (value) => value),
    };
    const transactions = {
      create: vi.fn((value) => value),
      save: vi.fn(async (value) => ({ id: 33, ...value })),
    };
    const ledger = {
      create: vi.fn((value) => value),
      save: vi.fn(async (value) => value),
    };
    const manager = {
      getRepository: vi.fn((entity) => {
        if (entity === SecurityDepositPayment) return payments;
        if (entity === User) return users;
        if (entity === AgentBalance) return balances;
        if (entity === MfsTransaction) return transactions;
        if (entity === AgentBalanceLedger) return ledger;
        return notifications;
      }),
    };
    const dataSource = {
      transaction: vi.fn(async (callback) => callback(manager)),
    };
    const service = new SecurityDepositsService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      dataSource as never,
      { record: vi.fn() } as never,
    );

    await service.review({ id: 1 } as never, 12, 'approve');

    expect(agent.securityDepositAmount).toBe('12500.00');
    expect(agent.securityDepositApprovedAt).toBe(approvedAt);
    expect(users.save).toHaveBeenCalledWith(agent);
    expect(balance.balance).toBe('3500.00');
    expect(transactions.save).toHaveBeenCalledWith(expect.objectContaining({
      transactionCode: 'SD-12',
      amount: '2500.00',
      balanceBefore: '1000.00',
      balanceAfter: '3500.00',
    }));
    expect(ledger.save).toHaveBeenCalledWith(expect.objectContaining({
      entryType: 'ADMIN_CASH_IN',
      balanceBefore: '1000.00',
      balanceAfter: '3500.00',
    }));
  });

  it('does not allow an already reviewed payment to be approved again', async () => {
    const alreadyApproved = { id: 12, status: SecurityDepositStatus.APPROVED };
    const paymentRepo = { createQueryBuilder: () => ({ setLock: () => ({ where: () => ({ getOne: vi.fn().mockResolvedValue(alreadyApproved) }) }) }) };
    const dataSource = { transaction: async (callback: (manager: unknown) => unknown) => callback({ getRepository: () => paymentRepo }) };
    const service = new SecurityDepositsService({} as never, {} as never, {} as never, {} as never, dataSource as never, { record: vi.fn() } as never);
    await expect(service.review({ id: 1 } as never, 12, 'approve')).rejects.toThrow('Payment request has already been reviewed');
  });
});
