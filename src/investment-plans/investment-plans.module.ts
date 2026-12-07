import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLogsModule } from '../audit-logs/audit-logs.module.js';
import { InvestmentPlan } from './entities/investment-plan.entity.js';
import { InvestmentPlansController } from './investment-plans.controller.js';
import { InvestmentPlansService } from './investment-plans.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([InvestmentPlan]), AuditLogsModule],
  controllers: [InvestmentPlansController],
  providers: [InvestmentPlansService],
  exports: [InvestmentPlansService],
})
export class InvestmentPlansModule {}
