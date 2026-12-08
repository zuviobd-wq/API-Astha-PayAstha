import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLogsModule } from '../audit-logs/audit-logs.module.js';
import { CommissionLedger } from '../commissions/entities/commission-ledger.entity.js';
import { User } from '../users/entities/user.entity.js';
import { InvestmentPlan } from '../investment-plans/entities/investment-plan.entity.js';
import { AgentBalance } from './entities/agent-balance.entity.js';
import { AgentBalanceLedger } from './entities/agent-balance-ledger.entity.js';
import { Withdrawal } from '../withdrawals/entities/withdrawal.entity.js';
import { MfsCommissionSetting } from './entities/mfs-commission-setting.entity.js';
import { MfsTransaction } from './entities/mfs-transaction.entity.js';
import { PaymentChannel } from './entities/payment-channel.entity.js';
import { TransactionCommission } from './entities/transaction-commission.entity.js';
import { TransactionVerification } from './entities/transaction-verification.entity.js';
import { MfsCommissionsController } from './mfs-commissions.controller.js';
import { MfsCommissionsService } from './mfs-commissions.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      PaymentChannel,
      MfsCommissionSetting,
      MfsTransaction,
      TransactionVerification,
      TransactionCommission,
      CommissionLedger,
      Withdrawal,
      User,
      InvestmentPlan,
      AgentBalance,
      AgentBalanceLedger,
    ]),
    AuditLogsModule,
  ],
  controllers: [MfsCommissionsController],
  providers: [MfsCommissionsService],
  exports: [MfsCommissionsService],
})
export class MfsCommissionsModule {}
