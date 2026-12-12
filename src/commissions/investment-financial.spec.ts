import { BadRequestException, ConflictException } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import { RoleName } from '../common/enums/role-name.enum.js';
import { UserStatus } from '../common/enums/user-status.enum.js';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface.js';
import { calculateDailyCommission } from '../common/utils/decimal.util.js';
import { TransactionsService } from '../transactions/transactions.service.js';
import {
  WithdrawalsService,
  isWithdrawalDaySunday,
} from '../withdrawals/withdrawals.service.js';

const agentActor: AuthenticatedUser = {
  id: 2,
  email: 'agent@skypayment.com',
  fullName: 'Agent One',
  roleId: 2,
  roleName: RoleName.AGENT,
  status: UserStatus.ACTIVE,
  sessionId: 'sid-agent',
  permissions: ['withdrawals.create', 'transactions.create'],
};

describe('Investment, Commission, Withdrawal & Transaction Limit Rules', () => {
  it('calculates daily commission using exact Decimal precision', () => {
    expect(calculateDailyCommission(25000, 1)).toBe('250.00');
    expect(calculateDailyCommission(10000, 0.5)).toBe('50.00');
    expect(calculateDailyCommission(10000, 1)).toBe('100.00');
    expect(calculateDailyCommission(50000, 1.7)).toBe('850.00');
    expect(calculateDailyCommission('100000.00', '2.10')).toBe('2100.00');
    expect(calculateDailyCommission('33333.33', '1.50')).toBe('500.00');
  });

  describe('Weekly Sunday Withdrawal Rule', () => {
    it('identifies Sunday vs non-Sunday in Asia/Dhaka timezone', () => {
      // 2026-12-06 is Sunday in Asia/Dhaka
      expect(isWithdrawalDaySunday(new Date('2026-12-06T10:00:00+06:00'))).toBe(
        true,
      );
      // 2026-12-07 is Monday in Asia/Dhaka
      expect(isWithdrawalDaySunday(new Date('2026-12-07T10:00:00+06:00'))).toBe(
        false,
      );
    });

    it('rejects withdrawal requests submitted on non-Sunday days', async () => {
      const wdService = new WithdrawalsService(
        { findOne: vi.fn() } as any,
        { transaction: vi.fn() } as unknown as DataSource,
        { record: vi.fn() } as any,
      );

      await expect(
        wdService.create(
          agentActor,
          {
            amount: 500,
            paymentMethod: 'BKASH',
            accountDetails: '01700000000',
          },
          { ipAddress: '127.0.0.1', userAgent: 'Vitest' },
          new Date('2026-12-07T10:00:00+06:00'), // Monday
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects cross-agent idempotencyKey reuse to prevent IDOR', async () => {
      const wdService = new WithdrawalsService(
        {
          findOne: vi.fn().mockResolvedValue({
            id: 77,
            agentId: 999,
            idempotencyKey: 'wd-shared-key',
          }),
        } as any,
        { transaction: vi.fn() } as unknown as DataSource,
        { record: vi.fn() } as any,
      );

      await expect(
        wdService.create(
          agentActor,
          {
            amount: 500,
            paymentMethod: 'BKASH',
            accountDetails: '01700000000',
            idempotencyKey: 'wd-shared-key',
          },
          { ipAddress: '127.0.0.1', userAgent: 'Vitest' },
          new Date('2026-12-06T10:00:00+06:00'), // Sunday
        ),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('Daily Transaction Limit (24-Hour Window)', () => {
    it('computes remaining daily transaction limit accurately', async () => {
      const txService = new TransactionsService(
        {
          find: vi.fn()
            .mockResolvedValueOnce([{ amount: '70000.00', processedAt: new Date() }])
            .mockResolvedValueOnce([]),
        } as any,
        {
          find: vi.fn().mockResolvedValue([{ amount: '100000.00', expiresAt: null }]),
        } as any,
        { transaction: vi.fn() } as unknown as DataSource,
        { record: vi.fn() } as any,
      );

      const status = await txService.getDailyLimitStatus(agentActor.id);
      expect(status.dailyTransactionLimit).toBe('100000.00');
      expect(status.usedTransactionAmount).toBe('70000.00');
      expect(status.remainingTransactionLimit).toBe('30000.00');
    });

    it('rejects duplicate transaction reference numbers', async () => {
      const txService = new TransactionsService(
        {
          findOne: vi.fn().mockResolvedValue({ id: 99, referenceNumber: 'TXN-DUP' }),
        } as any,
        { find: vi.fn() } as any,
        { transaction: vi.fn() } as unknown as DataSource,
        { record: vi.fn() } as any,
      );

      await expect(
        txService.create(
          agentActor,
          {
            amount: 1000,
            transactionType: 'AGENT_TRANSFER',
            referenceNumber: 'TXN-DUP',
          },
          { ipAddress: '127.0.0.1', userAgent: 'Vitest' },
        ),
      ).rejects.toThrow(ConflictException);
    });
  });
});
