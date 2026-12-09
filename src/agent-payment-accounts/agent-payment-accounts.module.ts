import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLogsModule } from '../audit-logs/audit-logs.module.js';
import { AgentPaymentAccount } from './agent-payment-accounts.entity.js';
import { AgentPaymentAccountsController } from './agent-payment-accounts.controller.js';
import { AgentPaymentAccountsService } from './agent-payment-accounts.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([AgentPaymentAccount]), AuditLogsModule],
  controllers: [AgentPaymentAccountsController],
  providers: [AgentPaymentAccountsService],
})
export class AgentPaymentAccountsModule {}
