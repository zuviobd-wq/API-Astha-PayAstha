import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLogsModule } from '../audit-logs/audit-logs.module.js';
import { CommissionLedger } from '../commissions/entities/commission-ledger.entity.js';
import { WithdrawalSetting } from './entities/withdrawal-setting.entity.js';
import { Withdrawal } from './entities/withdrawal.entity.js';
import { WithdrawalsController } from './withdrawals.controller.js';
import { WithdrawalsService } from './withdrawals.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([Withdrawal, CommissionLedger, WithdrawalSetting]),
    AuditLogsModule,
  ],
  controllers: [WithdrawalsController],
  providers: [WithdrawalsService],
  exports: [WithdrawalsService],
})
export class WithdrawalsModule {}
