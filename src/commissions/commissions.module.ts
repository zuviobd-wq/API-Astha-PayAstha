import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLogsModule } from '../audit-logs/audit-logs.module.js';
import { Investment } from '../investments/entities/investment.entity.js';
import { User } from '../users/entities/user.entity.js';
import { InvestmentPlan } from '../investment-plans/entities/investment-plan.entity.js';
import { AgentBalance } from '../mfs-commissions/entities/agent-balance.entity.js';
import { Withdrawal } from '../withdrawals/entities/withdrawal.entity.js';
import { CommissionsController } from './commissions.controller.js';
import { PublicCommissionsController } from './public-commissions.controller.js';
import { CommissionsService } from './commissions.service.js';
import { CommissionLedger } from './entities/commission-ledger.entity.js';
import { CommissionSetting } from './entities/commission-setting.entity.js';
import { Commission } from './entities/commission.entity.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Commission,
      CommissionSetting,
      CommissionLedger,
      Investment,
      Withdrawal,
      User,
      InvestmentPlan,
      AgentBalance,
    ]),
    AuditLogsModule,
  ],
  controllers: [CommissionsController, PublicCommissionsController],
  providers: [CommissionsService],
  exports: [CommissionsService],
})
export class CommissionsModule {}
