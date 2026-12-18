import { BadRequestException, ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { RoleName } from '../common/enums/role-name.enum.js';
import { UserStatus } from '../common/enums/user-status.enum.js';
import { ReferralRewardStatus } from './entities/referral-reward.entity.js';
import { ReferralWithdrawalStatus } from './entities/referral-withdrawal.entity.js';
import { ReferralWithdrawalsService } from './referral-withdrawals.service.js';
import {
  buildReferralLink,
  getBonusForReferralLevel,
  REFERRAL_DIRECT_BONUS,
  REFERRAL_SECOND_LEVEL_BONUS,
} from './referral.constants.js';
import { ReferralsService } from './referrals.service.js';

describe('ReferralsService & ReferralWithdrawalsService', () => {
  it('returns exact centralized bonus amounts for levels 1, 2, 3, and 4', () => {
    expect(getBonusForReferralLevel(1)).toBe(REFERRAL_DIRECT_BONUS);
    expect(getBonusForReferralLevel(2)).toBe(REFERRAL_SECOND_LEVEL_BONUS);
    expect(getBonusForReferralLevel(3)).toBe('0.00');
    expect(getBonusForReferralLevel(4)).toBe('0.00');
    expect(buildReferralLink('SH123')).toBe(
      'https://asthapay.site/register?ref=SH123',
    );
  });

  it('rejects invalid, inactive, and self-referral codes', async () => {
    const qb = {
      innerJoinAndSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      getOne: vi.fn(),
    };
    const usersRepo = {
      createQueryBuilder: vi.fn(() => qb),
    } as never;

    const service = new ReferralsService(
      usersRepo,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    qb.getOne.mockResolvedValueOnce(null);
    await expect(service.validateReferralCode('INVALID')).rejects.toThrow(
      BadRequestException,
    );

    qb.getOne.mockResolvedValueOnce({
      id: 10,
      fullName: 'Arko',
      businessName: 'Arko Pay',
      referralCode: 'SH123',
      status: UserStatus.SUSPENDED,
      role: { name: RoleName.AGENT },
    });
    await expect(service.validateReferralCode('SH123')).rejects.toThrow(
      'inactive',
    );

    qb.getOne.mockResolvedValueOnce({
      id: 10,
      fullName: 'Arko',
      businessName: 'Arko Pay',
      referralCode: 'SH123',
      status: UserStatus.ACTIVE,
      role: { name: RoleName.AGENT },
    });
    await expect(service.validateReferralCode('SH123', 10)).rejects.toThrow(
      'Self-referral',
    );

    qb.getOne.mockResolvedValueOnce({
      id: 10,
      fullName: 'Arko',
      businessName: 'Arko Pay',
      referralCode: 'SH123',
      status: UserStatus.ACTIVE,
      role: { name: RoleName.AGENT },
    });
    const valid = await service.validateReferralCode('sh123', 20);
    expect(valid.valid).toBe(true);
    expect(valid.referrer.id).toBe(10);
  });

  it('creates Level 1 (400) and Level 2 (50) PENDING rewards and never Level 3+', async () => {
    const inserted: Array<Record<string, unknown>> = [];
    const agentsById = new Map([
      [
        1,
        {
          id: 1,
          referredByAgentId: null,
          status: UserStatus.ACTIVE,
          role: { name: RoleName.AGENT },
        },
      ],
      [
        2,
        {
          id: 2,
          referredByAgentId: 1,
          status: UserStatus.ACTIVE,
          role: { name: RoleName.AGENT },
        },
      ],
      [
        3,
        {
          id: 3,
          referredByAgentId: 2,
          status: UserStatus.ACTIVE,
          role: { name: RoleName.AGENT },
        },
      ],
      [
        4,
        {
          id: 4,
          referredByAgentId: 3,
          status: UserStatus.ACTIVE,
          role: { name: RoleName.AGENT },
        },
      ],
    ]);

    const mockUserRepo = {
      findOne: vi.fn(async ({ where }: { where: { id: number } }) =>
        agentsById.get(where.id) ?? null,
      ),
    };

    const mockRewardRepo = {
      createQueryBuilder: vi.fn(() => {
        let pendingVal: Record<string, unknown> | null = null;
        return {
          insert: vi.fn().mockReturnThis(),
          into: vi.fn().mockReturnThis(),
          values: vi.fn((val: Record<string, unknown>) => {
            pendingVal = val;
            return {
              orIgnore: vi.fn().mockReturnThis(),
              execute: vi.fn(async () => {
                if (pendingVal) inserted.push(pendingVal);
                return { identifiers: [{ id: inserted.length }] };
              }),
            };
          }),
        };
      }),
      findOne: vi.fn(async ({ where }: { where: Record<string, unknown> }) => ({
        id: inserted.length,
        ...where,
        status: ReferralRewardStatus.PENDING,
      })),
    };

    const manager = {
      getRepository: vi.fn((entity: { name?: string }) =>
        entity.name === 'User' ? mockUserRepo : mockRewardRepo,
      ),
    } as never;

    const service = new ReferralsService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    // Arko (1) -> Korim (2): only Level 1 (400)
    await service.createPendingRewardsForRegisteredAgent(manager, 2, 1);
    expect(inserted).toHaveLength(1);
    expect(inserted[0]).toMatchObject({
      beneficiaryAgentId: 1,
      referredAgentId: 2,
      referralLevel: 1,
      bonusAmount: '400.00',
      status: ReferralRewardStatus.PENDING,
    });

    // Korim (2) -> Rohim (3): Level 1 (400 for Korim) + Level 2 (50 for Arko)
    inserted.length = 0;
    await service.createPendingRewardsForRegisteredAgent(manager, 3, 2);
    expect(inserted).toHaveLength(2);
    expect(inserted[0]).toMatchObject({
      beneficiaryAgentId: 2,
      referredAgentId: 3,
      referralLevel: 1,
      bonusAmount: '400.00',
    });
    expect(inserted[1]).toMatchObject({
      beneficiaryAgentId: 1,
      referredAgentId: 3,
      referralLevel: 2,
      bonusAmount: '50.00',
    });

    // Rohim (3) -> Modhu (4): Level 1 (400 for Rohim) + Level 2 (50 for Korim), Arko (1) gets nothing
    inserted.length = 0;
    await service.createPendingRewardsForRegisteredAgent(manager, 4, 3);
    expect(inserted).toHaveLength(2);
    expect(inserted.map((r) => r.beneficiaryAgentId)).toEqual([3, 2]);

    // Modhu (4) -> Jim (5): Level 1 (400 for Modhu) + Level 2 (50 for Rohim), Korim & Arko get nothing
    inserted.length = 0;
    await service.createPendingRewardsForRegisteredAgent(manager, 5, 4);
    expect(inserted).toHaveLength(2);
    expect(inserted.map((r) => r.beneficiaryAgentId)).toEqual([4, 3]);
  });

  it('activates PENDING rewards idempotently on deposit approval and credits wallets + ledger', async () => {
    const wallets = new Map<
      number,
      {
        agentId: number;
        availableBalance: string;
        reservedBalance: string;
        totalEarned: string;
        totalWithdrawn: string;
      }
    >();
    const ledgerEntries: Array<Record<string, unknown>> = [];
    const notifications: Array<Record<string, unknown>> = [];
    const pendingRewards = [
      {
        id: 101,
        beneficiaryAgentId: 1,
        referredAgentId: 3,
        referralLevel: 2,
        bonusAmount: '50.00',
        status: ReferralRewardStatus.PENDING,
        securityDepositPaymentId: null as number | null,
        approvedAt: null as Date | null,
      },
      {
        id: 102,
        beneficiaryAgentId: 2,
        referredAgentId: 3,
        referralLevel: 1,
        bonusAmount: '400.00',
        status: ReferralRewardStatus.PENDING,
        securityDepositPaymentId: null as number | null,
        approvedAt: null as Date | null,
      },
    ];

    const rewardRepo = {
      createQueryBuilder: vi.fn(() => ({
        setLock: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        andWhere: vi.fn().mockReturnThis(),
        orderBy: vi.fn().mockReturnThis(),
        addOrderBy: vi.fn().mockReturnThis(),
        getMany: vi.fn(async () =>
          pendingRewards.filter((r) => r.status === ReferralRewardStatus.PENDING),
        ),
      })),
      save: vi.fn(async (r: (typeof pendingRewards)[0]) => r),
    };

    let lockedWalletAgentId = 0;
    const walletRepo = {
      createQueryBuilder: vi.fn(() => ({
        insert: vi.fn().mockReturnThis(),
        values: vi.fn((val: { agentId: number }) => ({
          orIgnore: vi.fn().mockReturnThis(),
          execute: vi.fn(async () => {
            if (!wallets.has(val.agentId)) {
              wallets.set(val.agentId, {
                agentId: val.agentId,
                availableBalance: '0.00',
                reservedBalance: '0.00',
                totalEarned: '0.00',
                totalWithdrawn: '0.00',
              });
            }
          }),
        })),
        setLock: vi.fn().mockReturnThis(),
        where: vi.fn((_q: string, params: { agentId: number }) => {
          lockedWalletAgentId = params.agentId;
          return {
            getOne: vi.fn(async () => wallets.get(lockedWalletAgentId) ?? null),
          };
        }),
      })),
      save: vi.fn(async (w: { agentId: number; availableBalance: string; reservedBalance: string; totalEarned: string; totalWithdrawn: string }) => {
        wallets.set(w.agentId, w);
        return w;
      }),
    };

    const ledgerRepo = {
      create: vi.fn((x: Record<string, unknown>) => x),
      save: vi.fn(async (x: Record<string, unknown>) => {
        ledgerEntries.push(x);
        return x;
      }),
    };

    const notificationRepo = {
      create: vi.fn((x: Record<string, unknown>) => x),
      save: vi.fn(async (x: Record<string, unknown>) => {
        notifications.push(x);
        return x;
      }),
    };

    const userRepo = {
      findOne: vi.fn(async () => ({ id: 3, fullName: 'Rohim', referralCode: 'SPROHIM' })),
    };

    const manager = {
      getRepository: vi.fn((entity: { name?: string }) => {
        if (entity.name === 'ReferralReward') return rewardRepo;
        if (entity.name === 'ReferralWallet') return walletRepo;
        if (entity.name === 'ReferralWalletLedger') return ledgerRepo;
        if (entity.name === 'AgentNotification') return notificationRepo;
        return userRepo;
      }),
    } as never;

    const service = new ReferralsService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    const activated = await service.activateRewardsForApprovedDeposit(
      manager,
      3,
      900,
    );
    expect(activated).toHaveLength(2);
    expect(wallets.get(2)?.availableBalance).toBe('400.00');
    expect(wallets.get(1)?.availableBalance).toBe('50.00');
    expect(ledgerEntries).toHaveLength(2);
    expect(notifications).toHaveLength(2);

    // Duplicate approval call is a complete no-op
    const duplicate = await service.activateRewardsForApprovedDeposit(
      manager,
      3,
      900,
    );
    expect(duplicate).toHaveLength(0);
    expect(wallets.get(2)?.availableBalance).toBe('400.00');
    expect(ledgerEntries).toHaveLength(2);
  });

  it('handles referral withdrawal reservation, PAID finalization, and rejection refund safely', async () => {
    const wallet = {
      agentId: 2,
      availableBalance: '400.00',
      reservedBalance: '0.00',
      totalEarned: '400.00',
      totalWithdrawn: '0.00',
    };
    const withdrawalRecord = {
      id: 55,
      agentId: 2,
      amount: '400.00',
      status: ReferralWithdrawalStatus.PENDING,
      paymentMethod: 'bKash',
      accountDetails: 'Korim · 01700000000 · Personal',
      paymentAccountSnapshot: { id: 1 },
      paymentReference: null as string | null,
      proofImageUrl: null as string | null,
      adminId: null as number | null,
      adminRemarks: null as string | null,
      processedDate: null as Date | null,
    };

    const walletRepo = {
      createQueryBuilder: vi.fn(() => ({
        insert: vi.fn().mockReturnThis(),
        values: vi.fn().mockReturnThis(),
        orIgnore: vi.fn().mockReturnThis(),
        execute: vi.fn(async () => undefined),
        setLock: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        getOne: vi.fn(async () => wallet),
      })),
      save: vi.fn(async (w: typeof wallet) => Object.assign(wallet, w)),
    };

    const withdrawalRepo = {
      findOne: vi.fn(async () => null),
      createQueryBuilder: vi.fn(() => ({
        setLock: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        getOne: vi.fn(async () => withdrawalRecord),
      })),
      create: vi.fn((x: Record<string, unknown>) => ({ ...x, id: 55 })),
      save: vi.fn(async (x: Record<string, unknown>) =>
        Object.assign(withdrawalRecord, x),
      ),
    };

    const ledgerRepo = {
      create: vi.fn((x: Record<string, unknown>) => x),
      save: vi.fn(async (x: Record<string, unknown>) => x),
    };

    const accountRepo = {
      findOne: vi.fn(async () => ({
        id: 1,
        agentId: 2,
        methodType: 'MOBILE_BANKING',
        providerName: 'bKash',
        accountHolderName: 'Korim',
        accountNumber: '01700000000',
        accountOwnership: 'PERSONAL',
        bankName: null,
        bankAccountType: null,
        branchName: null,
        routingNumber: null,
        swiftCode: null,
        isActive: true,
      })),
    };

    const notificationRepo = {
      create: vi.fn((x: Record<string, unknown>) => x),
      save: vi.fn(async (x: Record<string, unknown>) => x),
    };

    const dataSource = {
      transaction: vi.fn(async (cb: (m: unknown) => Promise<unknown>) =>
        cb({
          getRepository: (entity: { name?: string }) => {
            if (entity.name === 'ReferralWallet') return walletRepo;
            if (entity.name === 'ReferralWithdrawal') return withdrawalRepo;
            if (entity.name === 'ReferralWalletLedger') return ledgerRepo;
            if (entity.name === 'AgentPaymentAccount') return accountRepo;
            return notificationRepo;
          },
        }),
      ),
    } as never;

    const audit = { record: vi.fn(async () => undefined) } as never;

    const wdService = new ReferralWithdrawalsService(
      walletRepo as never,
      withdrawalRepo as never,
      ledgerRepo as never,
      accountRepo as never,
      dataSource,
      audit,
    );

    const sundayNoon = new Date('2026-12-20T12:00:00+06:00');

    // Request 400 withdrawal on Sunday -> reserves 400, available becomes 0
    await wdService.createWithdrawal(
      2,
      {
        amount: '400.00',
        paymentAccountId: 1,
      },
      sundayNoon,
    );
    expect(wallet.availableBalance).toBe('0.00');
    expect(wallet.reservedBalance).toBe('400.00');

    // Second concurrent request cannot spend the same funds
    await expect(
      wdService.createWithdrawal(
        2,
        { amount: '100.00', paymentAccountId: 1 },
        sundayNoon,
      ),
    ).rejects.toThrow(BadRequestException);

    // Rejecting returns 400 to available balance
    await wdService.rejectWithdrawal(99, 55, 'Invalid number');
    expect(wallet.availableBalance).toBe('400.00');
    expect(wallet.reservedBalance).toBe('0.00');
    expect(withdrawalRecord.status).toBe(ReferralWithdrawalStatus.REJECTED);

    // Request again & mark PAID
    withdrawalRecord.status = ReferralWithdrawalStatus.PENDING;
    await wdService.createWithdrawal(
      2,
      {
        amount: '400.00',
        paymentAccountId: 1,
      },
      sundayNoon,
    );
    await wdService.payWithdrawal(99, 55, { paymentReference: 'TRX-123' });
    expect(wallet.availableBalance).toBe('0.00');
    expect(wallet.reservedBalance).toBe('0.00');
    expect(wallet.totalWithdrawn).toBe('400.00');
    expect(withdrawalRecord.status).toBe(ReferralWithdrawalStatus.PAID);

    // Duplicate pay attempt throws ConflictException
    await expect(
      wdService.payWithdrawal(99, 55, { paymentReference: 'TRX-123' }),
    ).rejects.toThrow(ConflictException);
  });

  it('enforces weekly 24-hour Asia/Dhaka withdrawal day configured by Admin', async () => {
    let savedSettingDay = 0; // Default Sunday
    const settingRepo = {
      findOne: vi.fn(async () => ({
        id: 2,
        withdrawalDayIndex: savedSettingDay,
        updatedAt: new Date(),
      })),
      upsert: vi.fn(async (row: { withdrawalDayIndex: number }) => {
        savedSettingDay = row.withdrawalDayIndex;
      }),
    };

    const wallet = {
      id: 1,
      agentId: 2,
      availableBalance: '500.00',
      reservedBalance: '0.00',
      totalEarned: '500.00',
      totalWithdrawn: '0.00',
    };
    const walletRepo = {
      createQueryBuilder: () => ({
        insert: () => ({ values: () => ({ orIgnore: () => ({ execute: vi.fn() }) }) }),
        setLock: () => ({ where: () => ({ getOne: vi.fn(async () => wallet) }) }),
      }),
    };
    const withdrawalRepo = {
      findOne: vi.fn(async () => null),
      create: vi.fn((d) => ({ ...d })),
      save: vi.fn(async (d) => ({ id: 88, ...d })),
    };
    const ledgerRepo = {
      create: vi.fn((d) => d),
      save: vi.fn(async (d) => d),
    };
    const accountRepo = {
      findOne: vi.fn(async () => ({
        id: 1,
        agentId: 2,
        methodType: 'MOBILE_BANKING',
        providerName: 'bKash',
        accountHolderName: 'Agent',
        accountNumber: '01711111111',
        accountOwnership: 'PERSONAL',
        isActive: true,
        deletedAt: null,
      })),
    };
    const dataSource = {
      transaction: vi.fn(async (fn: (m: unknown) => Promise<unknown>) =>
        fn({
          getRepository: (entity: { name: string }) => {
            if (entity.name === 'ReferralWallet') return walletRepo;
            if (entity.name === 'ReferralWithdrawal') return withdrawalRepo;
            if (entity.name === 'ReferralWalletLedger') return ledgerRepo;
            return accountRepo;
          },
        }),
      ),
    } as never;
    const audit = { record: vi.fn(async () => undefined) } as never;

    const wdService = new ReferralWithdrawalsService(
      walletRepo as never,
      withdrawalRepo as never,
      ledgerRepo as never,
      accountRepo as never,
      dataSource,
      audit,
      undefined,
      settingRepo as never,
    );

    // Sunday 2026-12-20 00:01 +06:00 -> open
    const sundayStart = new Date('2026-12-20T00:01:00+06:00');
    expect((await wdService.getWithdrawalWindowStatus(sundayStart)).isWindowOpen).toBe(true);

    // Monday 2026-12-21 00:01 +06:00 -> closed
    const mondayStart = new Date('2026-12-21T00:01:00+06:00');
    expect((await wdService.getWithdrawalWindowStatus(mondayStart)).isWindowOpen).toBe(false);
    await expect(
      wdService.createWithdrawal(2, { amount: '100.00', paymentAccountId: 1 }, mondayStart),
    ).rejects.toThrow(BadRequestException);

    // Admin changes day to Friday (5)
    const updated = await wdService.updateWithdrawalSchedule(1, 5);
    expect(updated.withdrawalDayIndex).toBe(5);
    expect(updated.withdrawalDay).toBe('Friday');

    // Sunday is now closed, Friday 2026-12-25 23:55 +06:00 is open (full 24h)
    expect((await wdService.getWithdrawalWindowStatus(sundayStart)).isWindowOpen).toBe(false);
    const fridayLate = new Date('2026-12-25T23:55:00+06:00');
    expect((await wdService.getWithdrawalWindowStatus(fridayLate)).isWindowOpen).toBe(true);
    await wdService.createWithdrawal(2, { amount: '100.00', paymentAccountId: 1 }, fridayLate);
    expect(wallet.availableBalance).toBe('400.00');
    expect(wallet.reservedBalance).toBe('100.00');
  });
});
