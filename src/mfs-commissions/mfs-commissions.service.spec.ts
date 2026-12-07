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
                  setLock: () => ({
                    where: () => ({ getOne: vi.fn().mockResolvedValue({ id: 2 }) }),
                  }),
                }),
              };
            }
            if (entity.name === 'MfsCommissionSetting') {
              return { findOne: vi.fn().mockResolvedValue(setting) };
            }
            if (entity.name === 'MfsTransaction') {
              return {
                createQueryBuilder: () => ({
                  where: () => ({
                    andWhere: () => ({
                      andWhere: () => ({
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
                      }),
                    }),
                  }),
                }),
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
            if (entity.name === 'TransactionVerification') {
              return { create: (v: unknown) => v, save: verSave };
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
});
