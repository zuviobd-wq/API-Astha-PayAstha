import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Decimal } from 'decimal.js';
import { randomUUID } from 'node:crypto';
import { DataSource, Repository } from 'typeorm';
import { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import {
  AgentTransactionStatus,
  AgentPayoutMethod,
  InvestmentStatus,
} from '../common/enums/investment.enum.js';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface.js';
import { formatMoney, toDecimal } from '../common/utils/decimal.util.js';
import { Investment } from '../investments/entities/investment.entity.js';
import type { RequestMeta } from '../permissions/permissions.service.js';
import { User } from '../users/entities/user.entity.js';
import type {
  CompleteAgentTransactionDto,
  CreateAgentTransactionDto,
  RejectAgentTransactionDto,
} from './dto/transaction.dto.js';
import { AgentTransaction } from './entities/agent-transaction.entity.js';
import { assertSecurityDepositApproved } from '../security-deposits/security-deposit-access.js';

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class TransactionsService {
  constructor(
    @InjectRepository(AgentTransaction)
    private readonly txRepo: Repository<AgentTransaction>,
    @InjectRepository(Investment)
    private readonly investmentRepo: Repository<Investment>,
    private readonly dataSource: DataSource,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  async getDailyLimitStatus(agentId: number, now: Date = new Date()) {
    const windowStart = new Date(now.getTime() - TWENTY_FOUR_HOURS_MS);

    const [approvedInvestments, recentTransactions, pendingTransactions] = await Promise.all([
      this.investmentRepo.find({
        where: { agentId, status: InvestmentStatus.APPROVED },
      }),
      this.txRepo.find({
        where: {
          agentId,
          status: AgentTransactionStatus.COMPLETED,
        },
      }),
      this.txRepo.find({ where: { agentId, status: AgentTransactionStatus.PENDING } }),
    ]);

    const activeInvestments = approvedInvestments.filter(
      (inv) => !inv.expiresAt || inv.expiresAt > now,
    );

    const dailyLimit = activeInvestments.reduce(
      (sum, inv) => sum.plus(toDecimal(inv.amount)),
      new Decimal(0),
    );

    const recentCompleted = recentTransactions.filter(
      (tx) => (tx.processedAt ?? tx.createdAt) >= windowStart,
    );
    const usedAmount = recentCompleted.reduce(
      (sum, tx) => sum.plus(toDecimal(tx.amount)),
      new Decimal(0),
    );
    const reservedAmount = pendingTransactions.reduce(
      (sum, tx) => sum.plus(toDecimal(tx.amount)),
      new Decimal(0),
    );

    const remaining = Decimal.max(new Decimal(0), dailyLimit.minus(usedAmount).minus(reservedAmount));

    return {
      dailyTransactionLimit: formatMoney(dailyLimit),
      usedTransactionAmount: formatMoney(usedAmount),
      reservedTransactionAmount: formatMoney(reservedAmount),
      remainingTransactionLimit: formatMoney(remaining),
      windowHours: 24,
      windowStart: windowStart.toISOString(),
    };
  }

  async create(
    actor: AuthenticatedUser,
    dto: CreateAgentTransactionDto,
    meta: RequestMeta,
    now: Date = new Date(),
  ) {
    if (dto.idempotencyKey) {
      const existingByIdem = await this.txRepo.findOne({
        where: { idempotencyKey: dto.idempotencyKey },
      });
      if (existingByIdem) {
        if (existingByIdem.agentId !== actor.id) {
          throw new ConflictException('Idempotency key is already in use');
        }
        return existingByIdem;
      }
    }

    if (dto.payoutMethod === AgentPayoutMethod.BANK_TRANSFER && !dto.bankName?.trim()) {
      throw new BadRequestException('Bank name is required for bank transfers');
    }

    const refNumber = dto.referenceNumber?.trim() || `REQ-${Date.now()}-${randomUUID().slice(0, 8).toUpperCase()}`;
    if (await this.txRepo.findOne({ where: { referenceNumber: refNumber } })) {
      throw new ConflictException('Duplicate transaction reference number');
    }

    await assertSecurityDepositApproved(this.dataSource, actor.id);

    const requestAmount = toDecimal(dto.amount);
    const windowStart = new Date(now.getTime() - TWENTY_FOUR_HOURS_MS);

    const saved = await this.dataSource.transaction(async (manager) => {
      // Lock agent's user row to serialize concurrent transaction limit checks
      await manager
        .getRepository(User)
        .createQueryBuilder('u')
        .setLock('pessimistic_write')
        .where('u.id = :id', { id: actor.id })
        .getOne();

      const approvedInvestments = await manager.getRepository(Investment).find({
        where: { agentId: actor.id, status: InvestmentStatus.APPROVED },
      });
      const activeInvestments = approvedInvestments.filter(
        (inv) => !inv.expiresAt || inv.expiresAt > now,
      );

      const dailyLimit = activeInvestments.reduce(
        (sum, inv) => sum.plus(toDecimal(inv.amount)),
        new Decimal(0),
      );

      if (dailyLimit.lte(0)) {
        throw new BadRequestException(
          'Daily transaction limit is inactive without an approved investment',
        );
      }

      const recentTransactions = await manager
        .getRepository(AgentTransaction)
        .find({
          where: {
            agentId: actor.id,
            status: AgentTransactionStatus.COMPLETED,
          },
        });

      const usedAmount = recentTransactions.filter(
        (tx) => (tx.processedAt ?? tx.createdAt) >= windowStart,
      ).reduce(
        (sum, tx) => sum.plus(toDecimal(tx.amount)),
        new Decimal(0),
      );
      const pendingTransactions = await manager.getRepository(AgentTransaction).find({
        where: { agentId: actor.id, status: AgentTransactionStatus.PENDING },
      });
      const reservedAmount = pendingTransactions.reduce(
        (sum, tx) => sum.plus(toDecimal(tx.amount)),
        new Decimal(0),
      );

      const remaining = Decimal.max(
        new Decimal(0),
        dailyLimit.minus(usedAmount).minus(reservedAmount),
      );

      if (requestAmount.gt(remaining)) {
        throw new BadRequestException(
          `Transaction exceeds remaining 24-hour limit (${formatMoney(remaining)})`,
        );
      }

      const repo = manager.getRepository(AgentTransaction);
      return repo.save(
        repo.create({
          agentId: actor.id,
          amount: formatMoney(requestAmount),
          transactionType: dto.transactionType,
          referenceNumber: refNumber,
          idempotencyKey: dto.idempotencyKey ?? null,
          recipientInfo: dto.recipientInfo?.trim() ?? null,
          notes: dto.notes?.trim() ?? null,
          payoutMethod: dto.payoutMethod,
          accountHolderName: dto.accountHolderName.trim(),
          accountNumber: dto.accountNumber.trim(),
          bankName: dto.bankName?.trim() || null,
          limitAtRequest: formatMoney(dailyLimit),
          remainingLimitAtRequest: formatMoney(remaining),
          status: AgentTransactionStatus.PENDING,
        }),
      );
    });

    await this.auditLogsService.record({
      actorUserId: actor.id,
      targetUserId: actor.id,
      action: 'AGENT_TRANSACTION_REQUESTED',
      module: 'transactions',
      description: `Recorded transaction ${saved.referenceNumber} for ${saved.amount}`,
      newValues: {
        id: saved.id,
        amount: saved.amount,
        referenceNumber: saved.referenceNumber,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return saved;
  }

  async completeAdmin(id: number, admin: AuthenticatedUser, dto: CompleteAgentTransactionDto, meta: RequestMeta) {
    const saved = await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(AgentTransaction);
      const tx = await repo.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!tx) throw new BadRequestException('Transaction request not found');
      if (tx.status !== AgentTransactionStatus.PENDING) throw new ConflictException('Only pending requests can be completed');
      tx.status = AgentTransactionStatus.COMPLETED;
      tx.processedAt = new Date();
      tx.processedById = admin.id;
      tx.payoutReference = dto.payoutReference.trim();
      tx.adminRemarks = dto.adminRemarks?.trim() || null;
      return repo.save(tx);
    });
    await this.auditLogsService.record({
      actorUserId: admin.id, targetUserId: saved.agentId, action: 'AGENT_TRANSACTION_PAID', module: 'transactions',
      description: `Payout completed for request ${saved.referenceNumber}`,
      newValues: { id: saved.id, payoutReference: saved.payoutReference }, ipAddress: meta.ipAddress, userAgent: meta.userAgent,
    });
    return saved;
  }

  async rejectAdmin(id: number, admin: AuthenticatedUser, dto: RejectAgentTransactionDto, meta: RequestMeta) {
    const saved = await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(AgentTransaction);
      const tx = await repo.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!tx) throw new BadRequestException('Transaction request not found');
      if (tx.status !== AgentTransactionStatus.PENDING) throw new ConflictException('Only pending requests can be rejected');
      tx.status = AgentTransactionStatus.FAILED;
      tx.processedAt = new Date();
      tx.processedById = admin.id;
      tx.adminRemarks = dto.adminRemarks.trim();
      return repo.save(tx);
    });
    await this.auditLogsService.record({
      actorUserId: admin.id, targetUserId: saved.agentId, action: 'AGENT_TRANSACTION_REJECTED', module: 'transactions',
      description: `Payout request rejected: ${saved.referenceNumber}`,
      newValues: { id: saved.id, adminRemarks: saved.adminRemarks }, ipAddress: meta.ipAddress, userAgent: meta.userAgent,
    });
    return saved;
  }

  async findMyTransactions(
    agentId: number,
    options?: { page?: number; limit?: number },
  ) {
    const page = Math.max(1, options?.page ?? 1);
    const limit = Math.min(100, Math.max(1, options?.limit ?? 20));

    const [items, total] = await this.txRepo.findAndCount({
      where: { agentId },
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    return {
      items,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async findAllAdmin(options?: {
    page?: number;
    limit?: number;
    agentId?: number;
  }) {
    const page = Math.max(1, options?.page ?? 1);
    const limit = Math.min(100, Math.max(1, options?.limit ?? 20));

    const qb = this.txRepo
      .createQueryBuilder('tx')
      .leftJoin('tx.agent', 'agent')
      .addSelect(['agent.id', 'agent.fullName', 'agent.email'])
      .orderBy('tx.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    if (options?.agentId) {
      qb.andWhere('tx.agentId = :agentId', { agentId: options.agentId });
    }

    const [items, total] = await qb.getManyAndCount();
    return {
      items,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }
}
