import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module.js';
import { AuditLogsModule } from '../audit-logs/audit-logs.module.js';
import { Commission } from '../commissions/entities/commission.entity.js';
import { CommissionLedger } from '../commissions/entities/commission-ledger.entity.js';
import { Investment } from '../investments/entities/investment.entity.js';
import { User } from '../users/entities/user.entity.js';
import { AgentPaymentAccount } from '../agent-payment-accounts/agent-payment-accounts.entity.js';
import { InvestmentPlan } from '../investment-plans/entities/investment-plan.entity.js';
import { PaymentMethod } from '../payment-methods/entities/payment-method.entity.js';
import { AgentBalance } from './entities/agent-balance.entity.js';
import { AgentBalanceLedger } from './entities/agent-balance-ledger.entity.js';
import { AgentNotification } from './entities/agent-notification.entity.js';
import { Withdrawal } from '../withdrawals/entities/withdrawal.entity.js';
import { MfsCommissionSetting } from './entities/mfs-commission-setting.entity.js';
import { MfsTransaction } from './entities/mfs-transaction.entity.js';
import { MfsTransactionMessage } from './entities/mfs-transaction-message.entity.js';
import { PaymentChannel } from './entities/payment-channel.entity.js';
import { TransactionCommission } from './entities/transaction-commission.entity.js';
import { TransactionVerification } from './entities/transaction-verification.entity.js';
import { MfsCommissionsController } from './mfs-commissions.controller.js';
import { MfsCommissionsService } from './mfs-commissions.service.js';
import { MfsTransactionChatGateway } from './mfs-transaction-chat.gateway.js';

@Module({
  imports: [
    AuthModule,
    TypeOrmModule.forFeature([
      PaymentChannel,
      MfsCommissionSetting,
      MfsTransaction,
      MfsTransactionMessage,
      TransactionVerification,
      TransactionCommission,
      Commission,
      CommissionLedger,
      Investment,
      Withdrawal,
      User,
      AgentPaymentAccount,
      InvestmentPlan,
      AgentBalance,
      AgentBalanceLedger,
      AgentNotification,
      PaymentMethod,
    ]),
    AuditLogsModule,
  ],
  controllers: [MfsCommissionsController],
  providers: [MfsCommissionsService, MfsTransactionChatGateway],
  exports: [MfsCommissionsService],
})
export class MfsCommissionsModule {}
