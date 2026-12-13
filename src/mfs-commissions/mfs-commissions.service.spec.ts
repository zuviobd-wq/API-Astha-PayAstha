import { BadRequestException, ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import {
  CommissionModelType,
  CommissionStatus,
  LedgerEntryType,
  MfsChannelCode,
  MfsLimitMode,
  MfsLimitResetPolicy,
  MfsTransactionStatus,
  MfsTransactionType,
  MfsVerificationStatus,
} from '../common/enums/investment.enum.js';
import { AgentCategory } from '../common/enums/agent-category.enum.js';
import { CategoryTier } from '../common/enums/category-tier.enum.js';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface.js';
import { MfsCommissionsService } from './mfs-commissions.service.js';

const agentActor: AuthenticatedUser = {
  id: 2,
  email: 'agent@skypayment.com',
  fullName: 'Agent One',
  roleId: 2,
  roleName: 'AGENT',
  permissions: ['mfs_transactions.view', 'mfs_transactions.create'],
};

const adminActor: AuthenticatedUser = {
  id: 1,
  email: 'admin@skypayment.com',
  fullName: 'Admin',
  roleId: 1,
  roleName: 'ADMIN',
  permissions: ['mfs_transactions.verify', 'mfs_transactions.manage'],
};

const meta = { ipAddress: '127.0.0.1', userAgent: 'vitest' };

describe('MfsCommissionsService (Model B)', () => {
  it('rejects empty or invalid-image transaction messages before saving', async () => {
    const transaction = { transaction: vi.fn() };
    const service = new MfsCommissionsService(
      {} as never, {} as never, {} as never, {} as never, {} as never,
      {} as never, {} as never, transaction as never, {} as never,
    );

    await expect(service.sendTransactionMessage(agentActor, 15, {})).rejects.toThrow(
      'Enter a message or attach an image.',
    );
    await expect(service.sendTransactionMessage(
      agentActor,
      15,
      { content: 'Payment sent' },
      { buffer: Buffer.from('not an image'), mimetype: 'image/png', originalname: 'proof.png' },
    )).rejects.toThrow('Attachment must be a valid PNG, JPG, or WEBP image.');
    expect(transaction.transaction).not.toHaveBeenCalled();
  });

  it('does not expose another agent’s transaction conversation', async () => {
    const txRepo = { findOne: vi.fn().mockResolvedValue({ id: 15, agentId: 99 }) };
    const service = new MfsCommissionsService(
      {} as never, {} as never, txRepo as never, {} as never, {} as never,
      {} as never, {} as never, {} as never, {} as never,
    );

    await expect(service.listTransactionMessages(agentActor, 15)).rejects.toThrow(
      'Transaction not found',
    );
  });

  it('uses the deposit-inclusive stored balance once when calculating backend cash limits', async () => {
    const makeAggregateQuery = (result: Record<string, string>) => {
      const query = {
        where: vi.fn(() => query),
        andWhere: vi.fn(() => query),
        select: vi.fn(() => query),
        addSelect: vi.fn(() => query),
        setParameters: vi.fn(() => query),
        getRawOne: vi.fn().mockResolvedValue(result),
      };
      return query;
    };
    const transactionQueries = [
      makeAggregateQuery({ cashInTotal: '1000.00', cashOutTotal: '0.00' }),
      makeAggregateQuery({ total: '300.00' }),
      makeAggregateQuery({ total: '200.00' }),
    ];
    const manager = {
      getRepository: (entity: { name: string }) => {
        if (entity.name === 'AgentBalance') return { findOne: vi.fn().mockResolvedValue({ balance: '1000.00' }) };
        if (entity.name === 'MfsTransaction') return {
          createQueryBuilder: vi.fn(() => transactionQueries.shift()),
        };
        if (entity.name === 'MfsCommissionSetting') return { findOne: vi.fn().mockResolvedValue(null) };
        return {};
      },
    };
    const dataSource = {
      manager,
      getRepository: (entity: { name: string }) => {
        if (entity.name === 'User') return {
          findOne: vi.fn().mockResolvedValue({
            id: 2,
            fullName: 'Agent One',
            status: 'ACTIVE',
            agentCategory: AgentCategory.A,
            agentCategoryId: 4,
            securityDepositAmount: '20000.00',
            securityDepositApprovedAt: new Date('2026-12-01T00:00:00.000Z'),
            role: { name: 'AGENT' },
          }),
        };
        if (entity.name === 'InvestmentPlan') return {
          findOne: vi.fn().mockResolvedValue({
            id: 4,
            name: 'Category A',
            categoryTier: CategoryTier.A,
            minAmount: '1.00',
            maxAmount: '50000.00',
            cashInRate: '0.00',
            cashOutRate: '0.00',
          }),
        };
        return {};
      },
    };
    const service = new MfsCommissionsService(
      {} as never, {} as never, {} as never, {} as never, {} as never,
      {} as never, {} as never, dataSource as never, {} as never,
    );

    const limits = await service.getAdminAgentCashOperationLimits(2, new Date('2026-12-09T04:00:00Z'));

    expect(limits.availableBalance).toBe('1000.00');
    expect(limits.maximumCashInAmount).toBe('18700.00');
    expect(limits.maximumCashOutAmount).toBe('800.00');
  });

  it('requires private proof before approving an admin cash operation request', async () => {
    const transaction = {
      id: 27,
      status: MfsTransactionStatus.PENDING,
      isAdminCashOperationRequest: true,
      proofSubmittedAt: null,
      proofMessageId: null,
      paymentScreenshotUrl: null,
    };
    const txRepo = {
      createQueryBuilder: () => ({
        setLock: () => ({
          where: () => ({ getOne: vi.fn().mockResolvedValue(transaction) }),
        }),
      }),
    };
    const dataSource = {
      transaction: vi.fn(async (callback) => callback({
        getRepository: (entity: { name: string }) => entity.name === 'MfsTransaction' ? txRepo : {},
      })),
    };
    const service = new MfsCommissionsService(
      {} as never, {} as never, {} as never, {} as never, {} as never,
      {} as never, {} as never, dataSource as never, {} as never,
    );

    await expect(service.verifyAndCompleteTransaction(
      adminActor,
      transaction.id,
      {},
      meta,
    )).rejects.toThrow('The agent must submit payment proof before approval');
  });

  it('credits admin Cash-in immediately and records an acknowledgement request', async () => {
    const agentBalance = { agentId: 2, balance: '100.00', reservedBalance: '0.00' };
    const balanceLedgerSave = vi.fn(async (entry) => entry);
    const auditSave = vi.fn(async (entry) => entry);
    const manager = {
      getRepository: (entity: { name: string }) => {
        if (entity.name === 'User') return {
          createQueryBuilder: () => ({
            innerJoinAndSelect: () => ({
              where: () => ({
                andWhere: () => ({
                  setLock: () => ({ getOne: vi.fn().mockResolvedValue({ id: 2, status: 'ACTIVE', agentCategory: AgentCategory.A, agentCategoryId: 4, securityDepositAmount: '5100.00', securityDepositApprovedAt: new Date('2026-12-01T00:00:00.000Z'), role: { name: 'AGENT' } }) }),
                }),
              }),
            }),
          }),
        };
        if (entity.name === 'InvestmentPlan') return { findOne: vi.fn().mockResolvedValue({ id: 4, categoryTier: CategoryTier.A, minAmount: '1.00', maxAmount: '50000.00' }) };
        if (entity.name === 'MfsTransaction') {
          const makeChain = () => {
            const chain: Record<string, unknown> = {
              where: vi.fn(() => chain),
              andWhere: vi.fn(() => chain),
              select: vi.fn(() => chain),
              addSelect: vi.fn(() => chain),
              setParameters: vi.fn(() => chain),
              getCount: vi.fn().mockResolvedValue(0),
              getRawOne: vi.fn().mockResolvedValue({ total: '0', cashInTotal: '0', cashOutTotal: '0' }),
            };
            return chain;
          };
          return {
            create: (value: unknown) => value,
            save: vi.fn(async (value: Record<string, unknown>) => ({ id: 15, ...value })),
            createQueryBuilder: () => makeChain(),
          };
        }
        if (entity.name === 'MfsCommissionSetting') return { findOne: vi.fn().mockResolvedValue(null) };
        if (entity.name === 'AgentBalance') return {
          createQueryBuilder: () => ({ setLock: () => ({ where: () => ({ getOne: vi.fn().mockResolvedValue(agentBalance) }) }) }),
          save: vi.fn(async (value) => value),
        };
        if (entity.name === 'AgentBalanceLedger') return { create: (value) => value, save: balanceLedgerSave };
        if (entity.name === 'AgentNotification') return { findOne: vi.fn().mockResolvedValue(null), create: (value) => value, save: vi.fn(async (value) => value) };
        if (entity.name === 'AuditLog') return { create: (value) => value, save: auditSave };
        return {};
      },
    };
    const dataSource = { transaction: vi.fn(async (callback) => callback(manager)) };
    const service = new MfsCommissionsService(
      {} as never, {} as never, { findOne: vi.fn().mockResolvedValue(null) } as never,
      {} as never, {} as never, {} as never, {} as never, dataSource as never, {} as never,
    );

    const result = await service.performAdminCashIn(adminActor, 2, {
      categoryId: 4, amount: 5000, idempotencyKey: 'admin-cashin-1', notes: 'Top-up',
    }, meta, new Date('2026-12-09T04:00:00Z'));

    expect(result.status).toBe(MfsTransactionStatus.COMPLETED);
    expect(result.requiresAgentAcknowledgement).toBe(true);
    expect(result.balanceBefore).toBe('100.00');
    expect(result.balanceAfter).toBe('5100.00');
    expect(result.commissionRate).toBe('0.00');
    expect(result.commissionAmount).toBe('0.00');
    expect(balanceLedgerSave).toHaveBeenCalledWith(expect.objectContaining({ entryType: 'ADMIN_CASH_IN', balanceAfter: '5100.00' }));
    expect(auditSave).toHaveBeenCalledWith(expect.objectContaining({ action: 'AGENT_CASH_IN_PROCESSED' }));
  });

  it('rejects admin Cash-in above the remaining security-deposit limit', async () => {
    const txRepo = { findOne: vi.fn().mockResolvedValue(null) };
    const userQuery = {
      innerJoinAndSelect: () => ({
        where: () => ({
          andWhere: () => ({
            setLock: () => ({
              getOne: vi.fn().mockResolvedValue({
                id: 2,
                status: 'ACTIVE',
                agentCategory: AgentCategory.A,
                agentCategoryId: 4,
                securityDepositAmount: '20000.00',
                securityDepositApprovedAt: new Date(),
                role: { name: 'AGENT' },
              }),
            }),
          }),
        }),
      }),
    };
    const makeLimitChain = () => {
      const chain: Record<string, unknown> = {
        where: vi.fn(() => chain),
        andWhere: vi.fn(() => chain),
        select: vi.fn(() => chain),
        addSelect: vi.fn(() => chain),
        setParameters: vi.fn(() => chain),
        getCount: vi.fn().mockResolvedValue(0),
        getRawOne: vi.fn().mockResolvedValue({
          total: '0',
          cashInTotal: '1000.00',
          cashOutTotal: '0.00',
        }),
      };
      return chain;
    };
    const mfsTransactions = {
      create: (value: unknown) => value,
      save: vi.fn(async (value: Record<string, unknown>) => ({ id: 22, ...value })),
      createQueryBuilder: () => makeLimitChain(),
    };
    const balanceQuery = {
      setLock: () => ({
        where: () => ({ getOne: vi.fn().mockResolvedValue({ agentId: 2, balance: '1000.00', reservedBalance: '0.00' }) }),
      }),
    };
    const manager = {
      getRepository: (entity: { name: string }) => {
        if (entity.name === 'User') return { createQueryBuilder: () => userQuery };
        if (entity.name === 'InvestmentPlan') return {
          findOne: vi.fn().mockResolvedValue({
            id: 4,
            categoryTier: CategoryTier.A,
            minAmount: '1.00',
            maxAmount: '50000.00',
            cashInRate: '0.00',
          }),
        };
        if (entity.name === 'MfsTransaction') return mfsTransactions;
        if (entity.name === 'MfsCommissionSetting') return { findOne: vi.fn().mockResolvedValue(null) };
        if (entity.name === 'AgentBalance') return { createQueryBuilder: () => balanceQuery };
        return {};
      },
    };
    const dataSource = { transaction: vi.fn(async (callback) => callback(manager)) };
    const service = new MfsCommissionsService(
      {} as never, {} as never, txRepo as never, {} as never, {} as never,
      {} as never, {} as never, dataSource as never, {} as never,
    );

    await expect(service.performAdminCashIn(adminActor, 2, {
      categoryId: 4,
      amount: 19001,
      idempotencyKey: 'cash-in-over-limit',
    }, meta)).rejects.toThrow("remaining security-deposit Cash-in limit of ৳19000.00");
    expect(mfsTransactions.save).not.toHaveBeenCalled();
  });

  it('acknowledges an admin operation without applying another balance change', async () => {
    const operation = { id: 15, agentId: agentActor.id, requiresAgentAcknowledgement: true, agentAcknowledgedAt: null };
    const save = vi.fn(async (value) => value);
    const repository = {
      createQueryBuilder: () => ({ setLock: () => ({ where: () => ({ andWhere: () => ({ getOne: vi.fn().mockResolvedValue(operation) }) }) }) }),
      save,
    };
    const notificationRepo = { findOne: vi.fn().mockResolvedValue(null), save: vi.fn() };
    const auditRepo = { create: (value) => value, save: vi.fn(async (value) => value) };
    const getRepository = vi.fn(() => repository);
    const dataSource = { transaction: vi.fn(async (callback) => callback({ getRepository: (entity: { name: string }) => entity.name === 'AgentNotification' ? notificationRepo : entity.name === 'AuditLog' ? auditRepo : getRepository(entity) })) };
    const service = new MfsCommissionsService({} as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never, dataSource as never, {} as never);

    const result = await service.acknowledgeAdminBalanceOperation(agentActor, operation.id, meta, new Date('2026-12-09T04:00:00Z'));

    expect(result.agentAcknowledgedAt).toEqual(new Date('2026-12-09T04:00:00Z'));
    expect(save).toHaveBeenCalledOnce();
    expect(getRepository).toHaveBeenCalledOnce();
    expect(auditRepo.save).toHaveBeenCalledWith(expect.objectContaining({ action: 'ADMIN_BALANCE_OPERATION_ACKNOWLEDGED' }));
  });

  it('enforces COMBINED daily limit atomically and rejects overflow', async () => {
    const channelRepo = {
      findOne: vi.fn().mockResolvedValue({
        id: 1,
        code: MfsChannelCode.BKASH,
        isActive: true,
      }),
    };
    const txRepo = {
      findOne: vi.fn().mockResolvedValue(null),
    };

    const setting = {
      agentId: null,
      cashInRate: '0.50',
      cashOutRate: '1.00',
      minTransactionAmount: '100.00',
      maxTransactionAmount: '50000.00',
      dailyCombinedLimit: '100000.00',
      limitMode: MfsLimitMode.COMBINED,
      resetPolicy: MfsLimitResetPolicy.CALENDAR_DAY,
      isActive: true,
    };

    const dataSource = {
      transaction: vi.fn(async (cb) => {
        const manager = {
          getRepository: (entity: { name: string }) => {
            if (entity.name === 'User') {
              return {
                createQueryBuilder: () => ({
                  innerJoinAndSelect: () => ({
                    setLock: () => ({
                      where: () => ({ getOne: vi.fn().mockResolvedValue({ id: 2, status: 'ACTIVE', agentCategory: AgentCategory.B, role: { name: 'AGENT' } }) }),
                    })
                  }),
                }),
              };
            }
            if (entity.name === 'MfsCommissionSetting') {
              return { findOne: vi.fn().mockResolvedValue(setting) };
            }
            if (entity.name === 'InvestmentPlan') {
              return { findOne: vi.fn().mockResolvedValue({ id: 4, categoryTier: CategoryTier.B, minAmount: '100.00', maxAmount: '50000.00', cashInRate: '1.00', cashOutRate: '0.50' }) };
            }
            if (entity.name === 'AgentBalance') {
              return { createQueryBuilder: () => ({ setLock: () => ({ where: () => ({ getOne: vi.fn().mockResolvedValue({ balance: '100000.00', reservedBalance: '0.00' }) }) }) }) };
            }
            if (entity.name === 'MfsTransaction') {
              const chain: Record<string, unknown> = {
                where: vi.fn(() => chain),
                andWhere: vi.fn(() => chain),
                getMany: vi.fn().mockResolvedValue([
                  {
                    transactionType: MfsTransactionType.CASH_IN,
                    amount: '40000.00',
                  },
                  {
                    transactionType: MfsTransactionType.CASH_OUT,
                    amount: '45000.00',
                  },
                ]),
              };
              return {
                createQueryBuilder: () => chain,
              };
            }
            return {};
          },
        };
        return cb(manager);
      }),
    };

    const service = new MfsCommissionsService(
      channelRepo as never,
      {} as never,
      txRepo as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      dataSource as never,
      { record: vi.fn() } as never,
    );

    await expect(
      service.createAgentTransaction(
        agentActor,
        {
          channelCode: MfsChannelCode.BKASH,
          transactionType: MfsTransactionType.CASH_IN,
          categoryId: 4,
          amount: 20000,
          externalReferenceId: 'BKS-001',
        },
        meta,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects duplicate externalReferenceId', async () => {
    const txRepo = {
      findOne: vi.fn().mockResolvedValue({ id: 99, externalReferenceId: 'DUP-1' }),
    };

    const service = new MfsCommissionsService(
      {} as never,
      {} as never,
      txRepo as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { record: vi.fn() } as never,
    );

    await expect(
      service.createAgentTransaction(
        agentActor,
        {
          channelCode: MfsChannelCode.NAGAD,
          transactionType: MfsTransactionType.CASH_OUT,
          amount: 5000,
          externalReferenceId: 'DUP-1',
        },
        meta,
      ),
    ).rejects.toThrow(ConflictException);
  });

  it('verifies Cash-In and credits TRANSACTION ledger with backend-computed 0.50% commission', async () => {
    const ledgerCreate = vi.fn((v) => v);
    const ledgerSave = vi.fn(async (v) => v);
    const txCommSave = vi.fn(async (v) => ({ id: 50, ...v }));
    const verSave = vi.fn(async (v) => v);

    const pendingTx = {
      id: 10,
      transactionCode: 'MFS-10',
      agentId: 2,
      categoryId: 4,
      categoryTierSnapshot: 'B',
      paymentMethodId: null,
      channelCode: MfsChannelCode.BKASH,
      transactionType: MfsTransactionType.CASH_IN,
      amount: '50000.00',
      externalReferenceId: 'BKS-50000',
      transactionDate: new Date('2026-12-07T10:00:00Z'),
      status: MfsTransactionStatus.PENDING,
      verificationStatus: MfsVerificationStatus.UNVERIFIED,
      commissionRate: '0.50',
      commissionAmount: '250.00',
      commissionGenerated: false,
    };

    const dataSource = {
      transaction: vi.fn(async (cb) => {
        const manager = {
          getRepository: (entity: { name: string }) => {
            if (entity.name === 'MfsTransaction') {
              return {
                createQueryBuilder: () => ({
                  setLock: () => ({
                    where: () => ({ getOne: vi.fn().mockResolvedValue(pendingTx) }),
                  }),
                }),
                save: vi.fn(async (v) => v),
              };
            }
            if (entity.name === 'MfsCommissionSetting') {
              return {
                findOne: vi.fn().mockResolvedValue({
                  cashInRate: '0.50',
                  cashOutRate: '1.00',
                }),
              };
            }
            if (entity.name === 'InvestmentPlan') {
              return { findOne: vi.fn().mockResolvedValue({ id: 4, categoryTier: 'B' }) };
            }
            if (entity.name === 'TransactionVerification') {
              return { create: (v: unknown) => v, save: verSave };
            }
            if (entity.name === 'AgentBalance') {
              const balance = { agentId: 2, balance: '0.00', reservedBalance: '0.00' };
              return {
                createQueryBuilder: () => ({ setLock: () => ({ where: () => ({ getOne: vi.fn().mockResolvedValue(balance) }) }) }),
                save: vi.fn(async (v) => v),
              };
            }
            if (entity.name === 'AgentBalanceLedger') {
              return { create: (v: unknown) => v, save: vi.fn(async (v) => v) };
            }
            if (entity.name === 'TransactionCommission') {
              return {
                findOne: vi.fn().mockResolvedValue(null),
                create: (v: unknown) => v,
                save: txCommSave,
              };
            }
            if (entity.name === 'CommissionLedger') {
              return {
                createQueryBuilder: () => ({
                  setLock: () => ({
                    where: () => ({
                      andWhere: () => ({
                        orderBy: () => ({
                          getOne: vi.fn().mockResolvedValue({ balanceAfter: '100.00' }),
                        }),
                      }),
                    }),
                  }),
                }),
                create: ledgerCreate,
                save: ledgerSave,
              };
            }
            return {};
          },
        };
        return cb(manager);
      }),
    };

    const service = new MfsCommissionsService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      dataSource as never,
      { record: vi.fn() } as never,
    );

    const res = await service.verifyAndCompleteTransaction(
      adminActor,
      10,
      { verificationMethod: 'RECONCILIATION' },
      meta,
    );

    expect(res.status).toBe(MfsTransactionStatus.COMPLETED);
    expect(res.commissionAmount).toBe('250.00');
    expect(txCommSave).toHaveBeenCalledWith(
      expect.objectContaining({
        mfsTransactionId: 10,
        commissionAmount: '250.00',
        status: CommissionStatus.AVAILABLE,
      }),
    );
    expect(ledgerCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        commissionModel: CommissionModelType.TRANSACTION,
        entryType: LedgerEntryType.COMMISSION_CREDIT,
        amount: '250.00',
        balanceAfter: '350.00',
      }),
    );
  });

  it('verifies a Category B transaction that has a non-null paymentMethodId', async () => {
    const pendingTx = {
      id: 11,
      transactionCode: 'MFS-11',
      agentId: 2,
      categoryId: 4,
      categoryTierSnapshot: 'B',
      paymentMethodId: 3,
      isAdminCashOperationRequest: false,
      channelCode: 'BKASH',
      transactionType: MfsTransactionType.CASH_IN,
      amount: '10000.00',
      externalReferenceId: 'BKS-10000',
      transactionDate: new Date('2026-12-07T10:00:00Z'),
      status: MfsTransactionStatus.PENDING,
      verificationStatus: MfsVerificationStatus.UNVERIFIED,
      commissionRate: '1.00',
      commissionAmount: '100.00',
      commissionGenerated: false,
    };

    const dataSource = {
      transaction: vi.fn(async (cb) => {
        const manager = {
          getRepository: (entity: { name: string }) => {
            if (entity.name === 'MfsTransaction') {
              return {
                createQueryBuilder: () => ({
                  setLock: () => ({
                    where: () => ({ getOne: vi.fn().mockResolvedValue(pendingTx) }),
                  }),
                }),
                save: vi.fn(async (v) => v),
              };
            }
            if (entity.name === 'User') {
              return {
                findOne: vi.fn().mockResolvedValue({
                  id: 2,
                  status: 'ACTIVE',
                  agentCategory: AgentCategory.B,
                  role: { name: 'AGENT' },
                }),
              };
            }
            if (entity.name === 'InvestmentPlan') {
              return { findOne: vi.fn().mockResolvedValue({ id: 4, categoryTier: CategoryTier.B }) };
            }
            if (entity.name === 'TransactionVerification') {
              return { create: (v: unknown) => v, save: vi.fn(async (v) => v) };
            }
            if (entity.name === 'AgentBalance') {
              const balance = { agentId: 2, balance: '0.00', reservedBalance: '0.00' };
              return {
                createQueryBuilder: () => ({ setLock: () => ({ where: () => ({ getOne: vi.fn().mockResolvedValue(balance) }) }) }),
                save: vi.fn(async (v) => v),
              };
            }
            if (entity.name === 'AgentBalanceLedger') {
              return { create: (v: unknown) => v, save: vi.fn(async (v) => v) };
            }
            if (entity.name === 'TransactionCommission') {
              return {
                findOne: vi.fn().mockResolvedValue(null),
                create: (v: unknown) => v,
                save: vi.fn(async (v) => ({ id: 51, ...v })),
              };
            }
            if (entity.name === 'CommissionLedger') {
              return {
                createQueryBuilder: () => ({
                  setLock: () => ({
                    where: () => ({
                      andWhere: () => ({
                        orderBy: () => ({
                          getOne: vi.fn().mockResolvedValue({ balanceAfter: '0.00' }),
                        }),
                      }),
                    }),
                  }),
                }),
                create: (v: unknown) => v,
                save: vi.fn(async (v) => v),
              };
            }
            return {};
          },
        };
        return cb(manager);
      }),
    };

    const service = new MfsCommissionsService(
      {} as never, {} as never, {} as never, {} as never, {} as never,
      {} as never, {} as never, dataSource as never, { record: vi.fn() } as never,
    );

    const res = await service.verifyAndCompleteTransaction(
      adminActor,
      11,
      { verificationMethod: 'RECONCILIATION' },
      meta,
    );
    expect(res.status).toBe(MfsTransactionStatus.COMPLETED);
    expect(res.commissionAmount).toBe('100.00');
  });

  it('rejects a Category B Cash-out with non-null paymentMethodId and releases reserved balance', async () => {
    const balance = { agentId: 2, balance: '500.00', reservedBalance: '1000.00' };
    const pendingCashOut = {
      id: 12,
      transactionCode: 'MFS-12',
      agentId: 2,
      categoryId: 4,
      categoryTierSnapshot: 'B',
      paymentMethodId: 3,
      isAdminCashOperationRequest: false,
      transactionType: MfsTransactionType.CASH_OUT,
      amount: '1000.00',
      status: MfsTransactionStatus.PENDING,
      verificationStatus: MfsVerificationStatus.UNVERIFIED,
      commissionGenerated: false,
    };

    const dataSource = {
      transaction: vi.fn(async (cb) => {
        const manager = {
          getRepository: (entity: { name: string }) => {
            if (entity.name === 'MfsTransaction') {
              return {
                createQueryBuilder: () => ({
                  setLock: () => ({
                    where: () => ({ getOne: vi.fn().mockResolvedValue(pendingCashOut) }),
                  }),
                }),
                save: vi.fn(async (v) => v),
              };
            }
            if (entity.name === 'AgentBalance') {
              return {
                createQueryBuilder: () => ({ setLock: () => ({ where: () => ({ getOne: vi.fn().mockResolvedValue(balance) }) }) }),
                save: vi.fn(async (v) => v),
              };
            }
            if (entity.name === 'AgentBalanceLedger') {
              return { create: (v: unknown) => v, save: vi.fn(async (v) => v) };
            }
            return {};
          },
        };
        return cb(manager);
      }),
    };

    const service = new MfsCommissionsService(
      {} as never, {} as never, {} as never, {} as never, {} as never,
      {} as never, {} as never, dataSource as never, { record: vi.fn() } as never,
    );

    const res = await service.updateTransactionStatus(
      adminActor,
      12,
      { status: MfsTransactionStatus.REJECTED, remarks: 'Invalid ref' },
      meta,
    );
    expect(res.status).toBe(MfsTransactionStatus.REJECTED);
    expect(balance.balance).toBe('1500.00');
    expect(balance.reservedBalance).toBe('0.00');
  });

  it('reverses a completed Category A admin Cash-in even though commissionGenerated is false', async () => {
    const balance = { agentId: 2, balance: '5000.00', reservedBalance: '0.00' };
    const completedTierACashIn = {
      id: 13,
      transactionCode: 'MFS-13',
      agentId: 2,
      categoryId: 4,
      categoryTierSnapshot: 'A',
      paymentMethodId: null,
      isAdminCashOperationRequest: false,
      transactionType: MfsTransactionType.CASH_IN,
      amount: '5000.00',
      status: MfsTransactionStatus.COMPLETED,
      verificationStatus: MfsVerificationStatus.VERIFIED,
      commissionGenerated: false,
    };

    const dataSource = {
      transaction: vi.fn(async (cb) => {
        const manager = {
          getRepository: (entity: { name: string }) => {
            if (entity.name === 'MfsTransaction') {
              return {
                createQueryBuilder: () => ({
                  setLock: () => ({
                    where: () => ({ getOne: vi.fn().mockResolvedValue(completedTierACashIn) }),
                  }),
                }),
                save: vi.fn(async (v) => v),
              };
            }
            if (entity.name === 'InvestmentPlan') {
              return { findOne: vi.fn().mockResolvedValue({ id: 4, categoryTier: CategoryTier.A }) };
            }
            if (entity.name === 'AgentBalance') {
              return {
                createQueryBuilder: () => ({ setLock: () => ({ where: () => ({ getOne: vi.fn().mockResolvedValue(balance) }) }) }),
                save: vi.fn(async (v) => v),
              };
            }
            if (entity.name === 'AgentBalanceLedger') {
              return { create: (v: unknown) => v, save: vi.fn(async (v) => v) };
            }
            return {};
          },
        };
        return cb(manager);
      }),
    };

    const service = new MfsCommissionsService(
      {} as never, {} as never, {} as never, {} as never, {} as never,
      {} as never, {} as never, dataSource as never, { record: vi.fn() } as never,
    );

    const res = await service.updateTransactionStatus(
      adminActor,
      13,
      { status: MfsTransactionStatus.REVERSED, remarks: 'Reversed' },
      meta,
    );
    expect(res.status).toBe(MfsTransactionStatus.REVERSED);
    expect(balance.balance).toBe('0.00');
  });

  it('allows manual paymentMethodName and destinationPaymentNumber on CASH_OUT request and rejects whitespace-only number', async () => {
    const txRepo = { findOne: vi.fn().mockResolvedValue(null) };
    const savedNotification = vi.fn(async (v) => v);
    const makeChain = () => {
      const chain: Record<string, unknown> = {
        where: vi.fn(() => chain),
        andWhere: vi.fn(() => chain),
        select: vi.fn(() => chain),
        addSelect: vi.fn(() => chain),
        setParameters: vi.fn(() => chain),
        getCount: vi.fn().mockResolvedValue(0),
        getRawOne: vi.fn().mockResolvedValue({ total: '0', cashInTotal: '10000', cashOutTotal: '0' }),
      };
      return chain;
    };
    const manager = {
      getRepository: (entity: { name: string }) => {
        if (entity.name === 'User') {
          return {
            createQueryBuilder: () => ({
              innerJoinAndSelect: () => ({
                where: () => ({
                  andWhere: () => ({
                    setLock: () => ({
                      getOne: vi.fn().mockResolvedValue({
                        id: 2,
                        status: 'ACTIVE',
                        agentCategory: AgentCategory.A,
                        agentCategoryId: 4,
                        securityDepositAmount: '20000.00',
                        securityDepositApprovedAt: new Date('2026-12-01T00:00:00Z'),
                        role: { name: 'AGENT' },
                      }),
                    }),
                  }),
                }),
              }),
            }),
          };
        }
        if (entity.name === 'InvestmentPlan') {
          return {
            findOne: vi.fn().mockResolvedValue({
              id: 4,
              categoryTier: CategoryTier.A,
              minAmount: '100.00',
              maxAmount: '50000.00',
              cashInRate: '0.00',
              cashOutRate: '0.00',
            }),
          };
        }
        if (entity.name === 'AgentBalance') {
          return {
            createQueryBuilder: () => ({
              setLock: () => ({
                where: () => ({
                  getOne: vi.fn().mockResolvedValue({ agentId: 2, balance: '5000.00', reservedBalance: '0.00' }),
                }),
              }),
            }),
          };
        }
        if (entity.name === 'MfsCommissionSetting') {
          return { findOne: vi.fn().mockResolvedValue(null) };
        }
        if (entity.name === 'MfsTransaction') {
          return {
            findOne: vi.fn().mockResolvedValue(null),
            create: (v: unknown) => v,
            save: vi.fn(async (v: Record<string, unknown>) => ({ id: 88, ...v })),
            createQueryBuilder: () => makeChain(),
          };
        }
        if (entity.name === 'MfsTransactionMessage') {
          return { create: (v: unknown) => v, save: vi.fn(async (v) => v) };
        }
        if (entity.name === 'AgentNotification') {
          return { findOne: vi.fn().mockResolvedValue(null), create: (v: unknown) => v, save: savedNotification };
        }
        if (entity.name === 'AuditLog') {
          return { create: (v: unknown) => v, save: vi.fn(async (v) => v) };
        }
        return {};
      },
    };
    const dataSource = {
      transaction: vi.fn(async (cb) => cb(manager)),
    };
    const service = new MfsCommissionsService(
      {} as never, {} as never, txRepo as never, {} as never, {} as never,
      {} as never, {} as never, dataSource as never, { record: vi.fn() } as never,
    );

    await expect(
      service.createAdminCashOperationRequest(
        adminActor,
        2,
        {
          transactionType: MfsTransactionType.CASH_OUT,
          categoryId: 4,
          paymentMethodName: 'Nagad Personal',
          destinationPaymentNumber: '   ',
          amount: 1000,
          deadlineMinutes: 20,
          idempotencyKey: 'manual-cashout-blank',
        },
        meta,
      ),
    ).rejects.toThrow('Enter a payment number.');

    const created = await service.createAdminCashOperationRequest(
      adminActor,
      2,
      {
        transactionType: MfsTransactionType.CASH_OUT,
        categoryId: 4,
        paymentMethodName: 'Nagad Personal',
        destinationPaymentNumber: '01811223344',
        destinationAccountHolder: 'Agent Shop',
        paymentInstructions: 'Send to agent Nagad',
        amount: 1000,
        deadlineMinutes: 20,
        idempotencyKey: 'manual-cashout-1',
      },
      meta,
    );

    expect(created.paymentMethodId).toBeNull();
    expect(created.destinationPaymentMethodName).toBe('Nagad Personal');
    expect(created.destinationPaymentNumber).toBe('01811223344');
    expect(created.destinationAccountHolder).toBe('Agent Shop');
    expect(created.paymentInstructions).toBe('Send to agent Nagad');
    expect(savedNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining('Nagad Personal: 01811223344'),
      }),
    );
  });

  it('lists all cash operation agents with balances, cash-in/cash-out limits, and payment methods in O(n)', async () => {
    const now = new Date('2026-12-13T10:00:00Z');
    const mockAgents = [
      {
        id: 10,
        fullName: 'Rahim Agent',
        email: 'rahim@example.com',
        phone: '01711000001',
        businessName: 'Rahim Telecom',
        address: 'Dhaka',
        nidNumber: '1234567890',
        status: 'ACTIVE',
        agentCategory: 'B',
        agentCategoryId: 4,
        securityDepositAmount: '50000.00',
        securityDepositApprovedAt: new Date('2026-12-01T00:00:00Z'),
        profileImage: null,
      },
      {
        id: 20,
        fullName: 'Karim Agent',
        email: 'karim@example.com',
        phone: '01811000002',
        businessName: 'Karim Store',
        address: 'Chattogram',
        nidNumber: '9876543210',
        status: 'ACTIVE',
        agentCategory: 'A',
        agentCategoryId: 5,
        securityDepositAmount: null,
        securityDepositApprovedAt: null,
        profileImage: null,
      },
    ];

    let txQueryCall = 0;
    const txRepo = {
      createQueryBuilder: () => {
        txQueryCall += 1;
        if (txQueryCall === 1) {
          // Completed admin cash-in / cash-out totals
          return {
            select: () => ({
              addSelect: () => ({
                addSelect: () => ({
                  where: () => ({
                    andWhere: () => ({
                      andWhere: () => ({
                        andWhere: () => ({
                          andWhere: () => ({
                            groupBy: () => ({
                              addGroupBy: () => ({
                                getRawMany: vi.fn().mockResolvedValue([
                                  { agentId: '10', transactionType: MfsTransactionType.CASH_IN, total: '30000.00' },
                                  { agentId: '10', transactionType: MfsTransactionType.CASH_OUT, total: '10000.00' },
                                ]),
                              }),
                            }),
                          }),
                        }),
                      }),
                    }),
                  }),
                }),
              }),
            }),
          };
        }
        // Pending admin cash-in / cash-out totals
        return {
          select: () => ({
            addSelect: () => ({
              addSelect: () => ({
                where: () => ({
                  andWhere: () => ({
                    andWhere: () => ({
                      andWhere: () => ({
                        groupBy: () => ({
                          addGroupBy: () => ({
                            getRawMany: vi.fn().mockResolvedValue([
                              { agentId: '10', transactionType: MfsTransactionType.CASH_OUT, total: '5000.00' },
                            ]),
                          }),
                        }),
                      }),
                    }),
                  }),
                }),
              }),
            }),
          }),
        };
      },
    };

    const dataSource = {
      getRepository: (entity: { name: string }) => {
        if (entity.name === 'User') {
          return {
            createQueryBuilder: () => ({
              innerJoin: () => ({
                where: () => ({
                  andWhere: () => ({
                    select: () => ({
                      orderBy: () => ({
                        addOrderBy: () => ({
                          getMany: vi.fn().mockResolvedValue(mockAgents),
                        }),
                      }),
                    }),
                  }),
                }),
              }),
            }),
          };
        }
        if (entity.name === 'AgentBalance') {
          return {
            find: vi.fn().mockResolvedValue([
              { agentId: 10, balance: '70000.00' },
              { agentId: 20, balance: '0.00' },
            ]),
          };
        }
        if (entity.name === 'AgentPaymentAccount') {
          return {
            find: vi.fn().mockResolvedValue([
              {
                id: 1,
                agentId: 10,
                methodType: 'MOBILE_BANKING',
                providerName: 'bKash',
                bankName: null,
                accountNumber: '01711111111',
                accountHolderName: 'Rahim',
                isActive: true,
              },
              {
                id: 2,
                agentId: 20,
                methodType: 'BANK',
                providerName: null,
                bankName: 'City Bank',
                accountNumber: '12345678',
                accountHolderName: 'Karim',
                isActive: true,
              },
            ]),
          };
        }
        return {};
      },
    };

    const service = new MfsCommissionsService(
      {} as never,
      {} as never,
      txRepo as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      dataSource as never,
      { record: vi.fn() } as never,
    );

    const rows = await service.listAdminCashOperationAgents(now);

    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      id: 10,
      availableBalance: '70000.00',
      // Security deposit 50000 - held admin cash-in (30000 - 10000 = 20000) = 30000.00
      cashInLimit: '30000.00',
      // min(available 70000, held 20000) - pending cash-out 5000 = 15000.00
      cashOutLimit: '15000.00',
      paymentMethods: [
        expect.objectContaining({ name: 'bKash', accountNumber: '01711111111' }),
      ],
    });
    expect(rows[1]).toMatchObject({
      id: 20,
      availableBalance: '0.00',
      // No approved security deposit -> cannot Cash-in or Cash-out
      cashInLimit: '0.00',
      cashOutLimit: '0.00',
      paymentMethods: [
        expect.objectContaining({ name: 'City Bank', accountNumber: '12345678' }),
      ],
    });
  });

  it('requires screenshot & approved security deposit on Admin Cash-in, completes immediately, and applies Category B commission', async () => {
    const validPng = {
      buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]),
      mimetype: 'image/png',
      originalname: 'proof.png',
      size: 9,
    };
    const txRepo = {
      findOne: vi.fn().mockResolvedValue(null),
    };
    const savedTx = vi.fn(async (value: Record<string, unknown>) => ({ id: 99, ...value }));
    const savedMessage = vi.fn(async (value: Record<string, unknown>) => ({ id: 501, ...value }));
    const savedComm = vi.fn(async (value: Record<string, unknown>) => ({ id: 701, ...value }));
    const savedLedger = vi.fn(async (value: Record<string, unknown>) => ({ id: 801, ...value }));
    const balanceObj = { agentId: 10, balance: '50000.00', reservedBalance: '0.00' };

    const makeManager = (agentOverrides: Record<string, unknown> = {}) => ({
      getRepository: (entity: { name: string }) => {
        if (entity.name === 'User') {
          const mockAgent = {
            id: 10,
            status: 'ACTIVE',
            agentCategory: AgentCategory.B,
            agentCategoryId: 4,
            securityDepositAmount: '50000.00',
            securityDepositApprovedAt: new Date('2026-12-01T00:00:00Z'),
            role: { name: 'AGENT' },
            ...agentOverrides,
          };
          return {
            createQueryBuilder: () => ({
              setLock: () => ({
                where: () => ({
                  getOne: vi.fn().mockResolvedValue(mockAgent),
                }),
              }),
              innerJoinAndSelect: () => ({
                where: () => ({
                  andWhere: () => ({
                    setLock: () => ({
                      getOne: vi.fn().mockResolvedValue(mockAgent),
                    }),
                  }),
                }),
              }),
            }),
          };
        }
        if (entity.name === 'InvestmentPlan') {
          return {
            findOne: vi.fn().mockResolvedValue({
              id: 4,
              name: 'Category B',
              categoryTier: CategoryTier.B,
              cashInRate: '1.00',
              cashOutRate: '0.50',
            }),
          };
        }
        if (entity.name === 'AgentBalance') {
          return {
            createQueryBuilder: () => ({
              insert: () => ({ into: () => ({ values: () => ({ orIgnore: () => ({ execute: vi.fn() }) }) }) }),
              setLock: () => ({ where: () => ({ getOne: vi.fn().mockResolvedValue(balanceObj) }) }),
            }),
            save: vi.fn(async (value: Record<string, unknown>) => value),
          };
        }
        if (entity.name === 'MfsTransaction') {
          return {
            createQueryBuilder: () => ({
              select: () => ({
                addSelect: () => ({
                  where: () => ({
                    andWhere: () => ({
                      andWhere: () => ({
                        andWhere: () => ({
                          andWhere: () => ({
                            setParameters: () => ({
                              getRawOne: vi.fn().mockResolvedValue({ cashInTotal: '0.00', cashOutTotal: '0.00' }),
                            }),
                          }),
                        }),
                      }),
                    }),
                  }),
                }),
                where: () => ({
                  andWhere: () => ({
                    andWhere: () => ({
                      andWhere: () => ({
                        andWhere: () => ({
                          getRawOne: vi.fn().mockResolvedValue({ total: '0.00' }),
                        }),
                      }),
                    }),
                  }),
                }),
              }),
              where: () => ({
                andWhere: () => ({
                  andWhere: () => ({
                    getCount: vi.fn().mockResolvedValue(0),
                    andWhere: () => ({
                      andWhere: () => ({
                        select: () => ({
                          getRawOne: vi.fn().mockResolvedValue({ total: '0.00' }),
                        }),
                      }),
                    }),
                  }),
                }),
              }),
            }),
            findOne: vi.fn().mockResolvedValue(null),
            create: (value: Record<string, unknown>) => value,
            save: savedTx,
          };
        }
        if (entity.name === 'MfsTransactionMessage') {
          return { create: (value: Record<string, unknown>) => value, save: savedMessage };
        }
        if (entity.name === 'AgentBalanceLedger') {
          return { create: (value: Record<string, unknown>) => value, save: vi.fn(async (value: Record<string, unknown>) => value) };
        }
        if (entity.name === 'TransactionCommission') {
          return {
            findOne: vi.fn().mockResolvedValue(null),
            create: (value: Record<string, unknown>) => value,
            save: savedComm,
          };
        }
        if (entity.name === 'CommissionLedger') {
          return {
            createQueryBuilder: () => ({
              setLock: () => ({
                where: () => ({
                  andWhere: () => ({
                    orderBy: () => ({
                      getOne: vi.fn().mockResolvedValue(null),
                    }),
                  }),
                }),
              }),
            }),
            create: (value: Record<string, unknown>) => value,
            save: savedLedger,
          };
        }
        if (entity.name === 'AgentNotification') {
          return { findOne: vi.fn().mockResolvedValue(null), create: (value: Record<string, unknown>) => value, save: vi.fn(async (value: Record<string, unknown>) => value) };
        }
        if (entity.name === 'AuditLog') {
          return { create: (value: Record<string, unknown>) => value, save: vi.fn(async (value: Record<string, unknown>) => value) };
        }
        return {};
      },
    });

    const dataSource = {
      transaction: vi.fn(async (cb) => cb(makeManager())),
    };
    const service = new MfsCommissionsService(
      {} as never, {} as never, txRepo as never, {} as never, {} as never,
      {} as never, {} as never, dataSource as never, { record: vi.fn() } as never,
    );

    // 1. Missing screenshot -> rejected
    await expect(
      service.createAdminCashOperationRequest(
        adminActor,
        10,
        {
          transactionType: MfsTransactionType.CASH_IN,
          categoryId: 4,
          paymentMethodName: 'bKash',
          destinationPaymentNumber: '01711111111',
          amount: 30000,
          deadlineMinutes: 20,
          idempotencyKey: 'cash-in-no-screenshot',
        },
        meta,
      ),
    ).rejects.toThrow('Upload a payment screenshot before sending Cash-in.');

    // 2. Exceeds security deposit 50000 -> rejected
    await expect(
      service.createAdminCashOperationRequest(
        adminActor,
        10,
        {
          transactionType: MfsTransactionType.CASH_IN,
          categoryId: 4,
          paymentMethodName: 'bKash',
          destinationPaymentNumber: '01711111111',
          amount: 50001,
          deadlineMinutes: 20,
          idempotencyKey: 'cash-in-over-dp',
        },
        meta,
        validPng,
      ),
    ).rejects.toThrow("Amount exceeds the agent's remaining security-deposit Cash-in limit of ৳50000.00.");

    // 3. Valid Cash-in 30000 with screenshot -> immediately COMPLETED + Category B 1% commission (300.00)
    const completed = await service.createAdminCashOperationRequest(
      adminActor,
      10,
      {
        transactionType: MfsTransactionType.CASH_IN,
        categoryId: 4,
        paymentMethodName: 'bKash',
        destinationPaymentNumber: '01711111111',
        amount: 30000,
        deadlineMinutes: 20,
        idempotencyKey: 'cash-in-valid-30k',
      },
      meta,
      validPng,
    );

    expect(completed.status).toBe(MfsTransactionStatus.COMPLETED);
    expect(completed.verificationStatus).toBe(MfsVerificationStatus.VERIFIED);
    expect(completed.commissionRate).toBe('1.00');
    expect(completed.commissionAmount).toBe('300.00');
    expect(completed.proofMessageId).toBe(501);
    expect(savedComm).toHaveBeenCalledWith(
      expect.objectContaining({ commissionAmount: '300.00' }),
    );
    expect(savedLedger).toHaveBeenCalledOnce();
  });

  it('applies per-agent custom Cash-in rate override on Category B Cash-in when set by Admin', async () => {
    const validPng = {
      buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]),
      mimetype: 'image/png',
      originalname: 'proof.png',
      size: 9,
    };
    const txRepo = { findOne: vi.fn().mockResolvedValue(null) };
    const savedComm = vi.fn(async (value: Record<string, unknown>) => ({ id: 702, ...value }));
    const mockAgent = {
      id: 11,
      status: 'ACTIVE',
      agentCategory: AgentCategory.B,
      agentCategoryId: 4,
      customCashInRate: '2.50',
      customCashOutRate: '0.75',
      securityDepositAmount: '50000.00',
      securityDepositApprovedAt: new Date('2026-12-01T00:00:00Z'),
      role: { name: 'AGENT' },
    };
    const balanceObj = { agentId: 11, balance: '50000.00', reservedBalance: '0.00' };
    const manager = {
      getRepository: (entity: { name: string }) => {
        if (entity.name === 'User') {
          return {
            createQueryBuilder: () => ({
              setLock: () => ({ where: () => ({ getOne: vi.fn().mockResolvedValue(mockAgent) }) }),
              innerJoinAndSelect: () => ({
                where: () => ({ andWhere: () => ({ setLock: () => ({ getOne: vi.fn().mockResolvedValue(mockAgent) }) }) }),
              }),
            }),
          };
        }
        if (entity.name === 'InvestmentPlan') {
          return {
            findOne: vi.fn().mockResolvedValue({
              id: 4,
              name: 'Category B',
              categoryTier: CategoryTier.B,
              cashInRate: '1.00',
              cashOutRate: '0.50',
            }),
          };
        }
        if (entity.name === 'AgentBalance') {
          return {
            createQueryBuilder: () => ({
              insert: () => ({ into: () => ({ values: () => ({ orIgnore: () => ({ execute: vi.fn() }) }) }) }),
              setLock: () => ({ where: () => ({ getOne: vi.fn().mockResolvedValue(balanceObj) }) }),
            }),
            save: vi.fn(async (v: Record<string, unknown>) => v),
          };
        }
        if (entity.name === 'MfsTransaction') {
          return {
            createQueryBuilder: () => ({
              select: () => ({
                addSelect: () => ({
                  where: () => ({
                    andWhere: () => ({
                      andWhere: () => ({
                        andWhere: () => ({
                          andWhere: () => ({
                            setParameters: () => ({ getRawOne: vi.fn().mockResolvedValue({ cashInTotal: '0.00', cashOutTotal: '0.00' }) }),
                          }),
                        }),
                      }),
                    }),
                  }),
                }),
              }),
              where: () => ({
                andWhere: () => ({
                  andWhere: () => ({
                    getCount: vi.fn().mockResolvedValue(0),
                    andWhere: () => ({
                      andWhere: () => ({
                        select: () => ({ getRawOne: vi.fn().mockResolvedValue({ total: '0.00' }) }),
                      }),
                    }),
                  }),
                }),
              }),
            }),
            findOne: vi.fn().mockResolvedValue(null),
            create: (v: Record<string, unknown>) => v,
            save: vi.fn(async (v: Record<string, unknown>) => ({ id: 100, ...v })),
          };
        }
        if (entity.name === 'MfsTransactionMessage') {
          return { create: (v: Record<string, unknown>) => v, save: vi.fn(async (v: Record<string, unknown>) => ({ id: 502, ...v })) };
        }
        if (entity.name === 'AgentBalanceLedger' || entity.name === 'AuditLog') {
          return { create: (v: Record<string, unknown>) => v, save: vi.fn(async (v: Record<string, unknown>) => v) };
        }
        if (entity.name === 'TransactionCommission') {
          return { findOne: vi.fn().mockResolvedValue(null), create: (v: Record<string, unknown>) => v, save: savedComm };
        }
        if (entity.name === 'CommissionLedger') {
          return {
            createQueryBuilder: () => ({
              setLock: () => ({ where: () => ({ andWhere: () => ({ orderBy: () => ({ getOne: vi.fn().mockResolvedValue(null) }) }) }) }),
            }),
            create: (v: Record<string, unknown>) => v,
            save: vi.fn(async (v: Record<string, unknown>) => v),
          };
        }
        if (entity.name === 'AgentNotification') {
          return { findOne: vi.fn().mockResolvedValue(null), create: (v: Record<string, unknown>) => v, save: vi.fn(async (v: Record<string, unknown>) => v) };
        }
        return {};
      },
    };
    const service = new MfsCommissionsService(
      {} as never, {} as never, txRepo as never, {} as never, {} as never,
      {} as never, {} as never, { transaction: vi.fn(async (cb) => cb(manager)) } as never, { record: vi.fn() } as never,
    );

    const tx = await service.createAdminCashOperationRequest(
      { id: 1, roleName: 'ADMIN', email: 'admin@sky.com' } as never,
      11,
      {
        transactionType: MfsTransactionType.CASH_IN,
        categoryId: 4,
        paymentMethodName: 'bKash',
        destinationPaymentNumber: '01711111111',
        amount: 30000,
        deadlineMinutes: 20,
        idempotencyKey: 'custom-rate-cash-in',
      },
      { ipAddress: '127.0.0.1', userAgent: 'vitest' },
      validPng,
    );

    expect(tx.commissionRate).toBe('2.50');
    expect(tx.commissionAmount).toBe('750.00');
    expect(savedComm).toHaveBeenCalledWith(expect.objectContaining({ commissionRate: '2.50', commissionAmount: '750.00' }));
  });
});
