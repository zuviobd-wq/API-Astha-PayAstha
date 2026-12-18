import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgentPaymentAccount } from '../agent-payment-accounts/agent-payment-accounts.entity.js';
import { AuditLogsModule } from '../audit-logs/audit-logs.module.js';
import { AgentNotification } from '../mfs-commissions/entities/agent-notification.entity.js';
import { User } from '../users/entities/user.entity.js';
import { WithdrawalSetting } from '../withdrawals/entities/withdrawal-setting.entity.js';
import { ReferralReward } from './entities/referral-reward.entity.js';
import { ReferralWalletLedger } from './entities/referral-wallet-ledger.entity.js';
import { ReferralWallet } from './entities/referral-wallet.entity.js';
import { ReferralWithdrawal } from './entities/referral-withdrawal.entity.js';
import { ReferralWithdrawalsService } from './referral-withdrawals.service.js';
import { ReferralsController } from './referrals.controller.js';
import { ReferralsService } from './referrals.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      User,
      ReferralReward,
      ReferralWallet,
      ReferralWalletLedger,
      ReferralWithdrawal,
      AgentPaymentAccount,
      AgentNotification,
      WithdrawalSetting,
    ]),
    AuditLogsModule,
  ],
  controllers: [ReferralsController],
  providers: [ReferralsService, ReferralWithdrawalsService],
  exports: [ReferralsService, ReferralWithdrawalsService],
})
export class ReferralsModule {}
