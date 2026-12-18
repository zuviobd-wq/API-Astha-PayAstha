import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLogsModule } from '../audit-logs/audit-logs.module.js';
import { ReferralsModule } from '../referrals/referrals.module.js';
import { InvestmentPlan } from '../investment-plans/entities/investment-plan.entity.js';
import { PaymentMethod } from '../payment-methods/entities/payment-method.entity.js';
import { User } from '../users/entities/user.entity.js';
import { AgentPaymentAccount } from '../agent-payment-accounts/agent-payment-accounts.entity.js';
import { AgentNotification } from '../mfs-commissions/entities/agent-notification.entity.js';
import { AgentBalance } from '../mfs-commissions/entities/agent-balance.entity.js';
import { AgentBalanceLedger } from '../mfs-commissions/entities/agent-balance-ledger.entity.js';
import { MfsTransaction } from '../mfs-commissions/entities/mfs-transaction.entity.js';
import { SecurityDepositPayment } from './entities/security-deposit-payment.entity.js';
import { SecurityDepositReturn } from './entities/security-deposit-return.entity.js';
import { SecurityDepositsController } from './security-deposits.controller.js';
import { SecurityDepositsService } from './security-deposits.service.js';

@Module({ imports: [TypeOrmModule.forFeature([SecurityDepositPayment, SecurityDepositReturn, InvestmentPlan, PaymentMethod, User, AgentNotification, AgentPaymentAccount, AgentBalance, AgentBalanceLedger, MfsTransaction]), AuditLogsModule, ReferralsModule], controllers: [SecurityDepositsController], providers: [SecurityDepositsService], exports: [SecurityDepositsService] })
export class SecurityDepositsModule {}
