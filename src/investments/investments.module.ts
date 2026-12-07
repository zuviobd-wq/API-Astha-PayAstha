import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLogsModule } from '../audit-logs/audit-logs.module.js';
import { CommissionSetting } from '../commissions/entities/commission-setting.entity.js';
import { InvestmentPlan } from '../investment-plans/entities/investment-plan.entity.js';
import { PaymentMethod } from '../payment-methods/entities/payment-method.entity.js';
import { Investment } from './entities/investment.entity.js';
import { InvestmentsController } from './investments.controller.js';
import { InvestmentsService } from './investments.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Investment,
      InvestmentPlan,
      PaymentMethod,
      CommissionSetting,
    ]),
    AuditLogsModule,
  ],
  controllers: [InvestmentsController],
  providers: [InvestmentsService],
  exports: [InvestmentsService],
})
export class InvestmentsModule {}
