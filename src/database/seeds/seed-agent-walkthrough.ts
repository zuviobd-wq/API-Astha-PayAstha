import 'dotenv/config';
import { AgentTransactionStatus, CommissionModelType, CommissionStatus, InvestmentStatus, LedgerEntryType, MfsChannelCode, MfsTransactionStatus, MfsTransactionType, MfsVerificationStatus, PlanStatus, WithdrawalStatus } from '../../common/enums/investment.enum.js';
import { RoleName } from '../../common/enums/role-name.enum.js';
import { UserStatus } from '../../common/enums/user-status.enum.js';
import { calculateDailyCommission, formatMoney, toDecimal } from '../../common/utils/decimal.util.js';
import { AgentTransaction } from '../../transactions/entities/agent-transaction.entity.js';
import { Commission } from '../../commissions/entities/commission.entity.js';
import { CommissionLedger } from '../../commissions/entities/commission-ledger.entity.js';
import { Investment } from '../../investments/entities/investment.entity.js';
import { InvestmentPlan } from '../../investment-plans/entities/investment-plan.entity.js';
import { PaymentMethod } from '../../payment-methods/entities/payment-method.entity.js';
import { PaymentChannel } from '../../mfs-commissions/entities/payment-channel.entity.js';
import { MfsTransaction } from '../../mfs-commissions/entities/mfs-transaction.entity.js';
import { User } from '../../users/entities/user.entity.js';
import { Withdrawal } from '../../withdrawals/entities/withdrawal.entity.js';
import dataSource from '../typeorm.config.js';

const DEMO_NOTE = 'DEMO WALKTHROUGH ONLY — no real payment or payout took place.';
const AGENT_NAME = 'AFTAB FARHAN ARKO';

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

function dhakaDate(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

async function seedAgentWalkthrough() {
  await dataSource.initialize();
  try {
    const result = await dataSource.transaction(async (manager) => {
      const users = manager.getRepository(User);
      const agents = await users
        .createQueryBuilder('user')
        .innerJoinAndSelect('user.role', 'role')
        .where('LOWER(user.fullName) = LOWER(:name)', { name: AGENT_NAME })
        .andWhere('user.status = :status', { status: UserStatus.ACTIVE })
        .andWhere('role.name = :role', { role: RoleName.AGENT })
        .getMany();

      if (agents.length !== 1) {
        throw new Error(`Expected one active ${AGENT_NAME} agent, found ${agents.length}.`);
      }
      const agent = agents[0];

      const plan = await manager.getRepository(InvestmentPlan).findOne({
        where: { status: PlanStatus.ACTIVE },
        order: { id: 'ASC' },
      });
      const paymentMethod = await manager.getRepository(PaymentMethod).findOne({
        where: { status: PlanStatus.ACTIVE },
        order: { id: 'ASC' },
      });
      const channel = await manager.getRepository(PaymentChannel).findOne({
        where: { code: MfsChannelCode.BKASH, isActive: true },
      });
      if (!plan || !paymentMethod || !channel) {
        throw new Error('An active investment plan, payment method, and bKash MFS channel are required.');
      }

      const investmentRepo = manager.getRepository(Investment);
      const commissionRepo = manager.getRepository(Commission);
      const ledgerRepo = manager.getRepository(CommissionLedger);
      const withdrawalRepo = manager.getRepository(Withdrawal);
      const agentTransactionRepo = manager.getRepository(AgentTransaction);
      const mfsTransactionRepo = manager.getRepository(MfsTransaction);
      const inserted: string[] = [];

      // A completed historical plan with a reversal trail, expired before today.
      // The credit and reversal ledger entries net to zero, so no funds are added.
      const historicalTxId = 'DEMO-ARKO-HISTORY-INV-001';
      let historicalInvestment = await investmentRepo.findOne({
        where: { transactionId: historicalTxId },
      });
      if (!historicalInvestment) {
        const approvedAt = daysAgo(100);
        const expiresAt = new Date(approvedAt.getTime() + plan.durationDays * 24 * 60 * 60 * 1000);
        historicalInvestment = await investmentRepo.save(
          investmentRepo.create({
            agentId: agent.id,
            planId: plan.id,
            paymentMethodId: paymentMethod.id,
            amount: formatMoney(plan.minAmount),
            dailyCommissionRate: plan.dailyCommissionRate,
            transactionId: historicalTxId,
            paymentScreenshotUrl: null,
            status: InvestmentStatus.APPROVED,
            approvedById: null,
            approvedAt,
            commissionStartAt: approvedAt,
            expiresAt,
            rejectionReason: null,
            notes: DEMO_NOTE,
            createdAt: approvedAt,
            updatedAt: approvedAt,
          }),
        );
        inserted.push('historical approved investment (expired)');
      }

      // Rejected sample request demonstrates the review outcome without creating a balance.
      const rejectedTxId = 'DEMO-ARKO-REJECTED-INV-001';
      if (!(await investmentRepo.findOne({ where: { transactionId: rejectedTxId } }))) {
        await investmentRepo.save(
          investmentRepo.create({
            agentId: agent.id,
            planId: plan.id,
            paymentMethodId: paymentMethod.id,
            amount: formatMoney(plan.minAmount),
            dailyCommissionRate: plan.dailyCommissionRate,
            transactionId: rejectedTxId,
            paymentScreenshotUrl: null,
            status: InvestmentStatus.REJECTED,
            approvedById: null,
            approvedAt: null,
            commissionStartAt: null,
            expiresAt: null,
            rejectionReason: 'DEMO WALKTHROUGH ONLY — sample request rejected for review-status example.',
            notes: DEMO_NOTE,
          }),
        );
        inserted.push('rejected investment request');
      }

      // Reversed commission rows appear in history; paired ledger rows return the
      // fixed-commission balance to exactly its previous value.
      for (const dayOffset of [18, 17]) {
        const commissionDate = dhakaDate(daysAgo(dayOffset));
        let commission = await commissionRepo.findOne({
          where: { investmentId: historicalInvestment.id, commissionDate },
        });
        if (!commission) {
          const amount = calculateDailyCommission(
            historicalInvestment.amount,
            historicalInvestment.dailyCommissionRate,
          );
          commission = await commissionRepo.save(
            commissionRepo.create({
              agentId: agent.id,
              investmentId: historicalInvestment.id,
              investmentAmount: historicalInvestment.amount,
              commissionPercentage: historicalInvestment.dailyCommissionRate,
              commissionAmount: amount,
              commissionDate,
              status: CommissionStatus.REVERSED,
            }),
          );
          inserted.push(`reversed fixed commission for ${commissionDate}`);
        }

        const hasCredit = await ledgerRepo.findOne({
          where: {
            agentId: agent.id,
            commissionModel: CommissionModelType.FIXED,
            referenceType: 'COMMISSION',
            referenceId: commission.id,
            entryType: LedgerEntryType.COMMISSION_CREDIT,
          },
        });
        if (!hasCredit) {
          const latest = await ledgerRepo.findOne({
            where: { agentId: agent.id, commissionModel: CommissionModelType.FIXED },
            order: { id: 'DESC' },
          });
          const balance = toDecimal(latest?.balanceAfter ?? '0');
          const credited = balance.plus(toDecimal(commission.commissionAmount));
          await ledgerRepo.save(ledgerRepo.create({
            agentId: agent.id,
            commissionModel: CommissionModelType.FIXED,
            entryType: LedgerEntryType.COMMISSION_CREDIT,
            amount: commission.commissionAmount,
            balanceAfter: formatMoney(credited),
            referenceType: 'COMMISSION',
            referenceId: commission.id,
            description: `${DEMO_NOTE} Historical fixed commission credit #${commission.id}.`,
          }));
          await ledgerRepo.save(ledgerRepo.create({
            agentId: agent.id,
            commissionModel: CommissionModelType.FIXED,
            entryType: LedgerEntryType.REVERSAL_DEBIT,
            amount: formatMoney(toDecimal(commission.commissionAmount).negated()),
            balanceAfter: formatMoney(balance),
            referenceType: 'COMMISSION',
            referenceId: commission.id,
            description: `${DEMO_NOTE} Reversal example; balance restored to its prior value.`,
          }));
          inserted.push(`net-zero ledger credit/reversal for commission #${commission.id}`);
        }
      }

      // Past completed and failed rows show both outcomes without affecting the current 24h cap.
      const transactionSamples = [
        { referenceNumber: 'DEMO-ARKO-TXN-COMPLETED-001', status: AgentTransactionStatus.COMPLETED, amount: '1200.00', days: 50 },
        { referenceNumber: 'DEMO-ARKO-TXN-FAILED-001', status: AgentTransactionStatus.FAILED, amount: '2500.00', days: 49 },
      ];
      for (const sample of transactionSamples) {
        if (!(await agentTransactionRepo.findOne({ where: { referenceNumber: sample.referenceNumber } }))) {
          const createdAt = daysAgo(sample.days);
          await agentTransactionRepo.save(agentTransactionRepo.create({
            agentId: agent.id,
            amount: sample.amount,
            transactionType: 'DEMO_AGENT_TRANSFER',
            referenceNumber: sample.referenceNumber,
            idempotencyKey: `DEMO-${sample.referenceNumber}`,
            recipientInfo: 'Demo recipient only',
            notes: DEMO_NOTE,
            status: sample.status,
            createdAt,
          }));
          inserted.push(`daily transaction ${sample.status.toLowerCase()}`);
        }
      }

      // Historical rejected MFS activity remains outside the current transaction-limit window.
      const mfsReference = 'DEMO-ARKO-MFS-REJECTED-001';
      if (!(await mfsTransactionRepo.findOne({ where: { externalReferenceId: mfsReference } }))) {
        await mfsTransactionRepo.save(mfsTransactionRepo.create({
          transactionCode: 'DEMO-MFS-ARKO-REJECTED-001',
          agentId: agent.id,
          paymentChannelId: channel.id,
          channelCode: channel.code,
          transactionType: MfsTransactionType.CASH_IN,
          amount: '7500.00',
          externalReferenceId: mfsReference,
          customerReference: 'DEMO-CUSTOMER-001',
          transactionDate: daysAgo(3),
          verificationStatus: MfsVerificationStatus.FAILED,
          status: MfsTransactionStatus.REJECTED,
          commissionRate: '0.00',
          commissionAmount: '0.00',
          commissionGenerated: false,
          verifiedById: null,
          verifiedAt: daysAgo(3),
          notes: DEMO_NOTE,
          idempotencyKey: 'DEMO-ARKO-MFS-REJECTED-001',
        }));
        inserted.push('rejected MFS Cash-In transaction');
      }

      // Rejected withdrawal examples are visible in history but create no ledger hold or payout.
      for (const model of [CommissionModelType.FIXED, CommissionModelType.TRANSACTION]) {
        const idempotencyKey = `DEMO-ARKO-WITHDRAWAL-${model}-REJECTED-001`;
        if (!(await withdrawalRepo.findOne({ where: { idempotencyKey } }))) {
          await withdrawalRepo.save(withdrawalRepo.create({
            agentId: agent.id,
            amount: '50.00',
            commissionModel: model,
            paymentMethod: 'DEMO ONLY',
            accountDetails: 'DEMO ONLY — no payout account or payment used.',
            idempotencyKey,
            requestDate: daysAgo(2),
            processedDate: daysAgo(1),
            adminId: null,
            status: WithdrawalStatus.REJECTED,
            adminRemarks: DEMO_NOTE,
          }));
          inserted.push(`${model.toLowerCase()} rejected withdrawal history`);
        }
      }

      return { agentId: agent.id, inserted };
    });
    console.log(JSON.stringify(result));
  } finally {
    await dataSource.destroy();
  }
}

await seedAgentWalkthrough();
