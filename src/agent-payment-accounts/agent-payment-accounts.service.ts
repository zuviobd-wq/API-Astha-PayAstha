import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import { RoleName } from '../common/enums/role-name.enum.js';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface.js';
import type { RequestMeta } from '../permissions/permissions.service.js';
import { User } from '../users/entities/user.entity.js';
import type { CreateAgentPaymentAccountDto, UpdateAgentPaymentAccountDto } from './agent-payment-accounts.dto.js';
import { AgentPaymentAccount } from './agent-payment-accounts.entity.js';

@Injectable()
export class AgentPaymentAccountsService {
  constructor(
    @InjectRepository(AgentPaymentAccount) private readonly accounts: Repository<AgentPaymentAccount>,
    private readonly audit: AuditLogsService,
  ) {}

  listMine(agentId: number) {
    return this.accounts.find({ where: { agentId, deletedAt: IsNull() }, order: { isActive: 'DESC', createdAt: 'DESC' } });
  }

  async listForAdmin(agentId: number) {
    await this.assertAgent(agentId);
    return this.listMine(agentId);
  }

  async create(actor: AuthenticatedUser, dto: CreateAgentPaymentAccountDto, meta: RequestMeta) {
    const accountHolderName = dto.accountHolderName.trim();
    const accountNumber = dto.accountNumber.trim();
    const providerName = dto.methodType === 'MOBILE_BANKING' ? dto.providerName?.trim() || null : null;
    const bankName = dto.methodType === 'BANK' ? dto.bankName?.trim() || null : null;
    const bankAccountType = dto.methodType === 'BANK' ? dto.bankAccountType?.trim() || null : null;
    const branchName = dto.methodType === 'BANK' ? dto.branchName?.trim() || null : null;

    if (!accountHolderName || !accountNumber) {
      throw new BadRequestException('Account holder name and account number are required');
    }
    if (dto.methodType === 'MOBILE_BANKING' && !providerName) {
      throw new BadRequestException('Mobile banking provider name is required');
    }
    if (dto.methodType === 'BANK' && (!bankName || !bankAccountType || !branchName)) {
      throw new BadRequestException('Bank name, account type, and branch name are required');
    }

    const account = this.accounts.create({
      ...dto,
      agentId: actor.id,
      providerName,
      bankName,
      bankAccountType,
      branchName,
      routingNumber: dto.methodType === 'BANK' ? dto.routingNumber?.trim() || null : null,
      swiftCode: dto.methodType === 'BANK' ? dto.swiftCode?.trim() || null : null,
      notes: dto.notes?.trim() || null,
      accountHolderName,
      accountNumber,
      isActive: true,
    });
    const saved = await this.accounts.save(account);
    await this.recordAudit(actor, 'AGENT_PAYMENT_ACCOUNT_CREATED', saved, meta);
    return saved;
  }

  async update(actor: AuthenticatedUser, id: number, dto: UpdateAgentPaymentAccountDto, meta: RequestMeta) {
    const account = await this.accounts.findOne({ where: { id, agentId: actor.id, deletedAt: IsNull() } });
    if (!account) throw new NotFoundException('Payment account not found');
    Object.assign(account, dto);
    const effectiveMethodType = dto.methodType ?? account.methodType;
    if (effectiveMethodType === 'MOBILE_BANKING') {
      account.bankName = null;
      account.bankAccountType = null;
      account.branchName = null;
      account.routingNumber = null;
      account.swiftCode = null;
    } else {
      account.providerName = null;
    }
    for (const key of ['accountHolderName', 'accountNumber', 'providerName', 'bankName', 'bankAccountType', 'branchName', 'routingNumber', 'swiftCode', 'notes'] as const) {
      const value = dto[key];
      if (typeof value === 'string') {
        (account as unknown as Record<string, unknown>)[key] = value.trim() || null;
      }
    }
    if (!account.accountHolderName || !account.accountNumber) {
      throw new BadRequestException('Account holder name and account number are required');
    }
    if (effectiveMethodType === 'MOBILE_BANKING' && !account.providerName) {
      throw new BadRequestException('Mobile banking provider name is required');
    }
    if (effectiveMethodType === 'BANK' && (!account.bankName || !account.bankAccountType || !account.branchName)) {
      throw new BadRequestException('Bank name, account type, and branch name are required');
    }
    const saved = await this.accounts.save(account);
    await this.recordAudit(actor, 'AGENT_PAYMENT_ACCOUNT_UPDATED', saved, meta);
    return saved;
  }

  async remove(actor: AuthenticatedUser, id: number, meta: RequestMeta) {
    const account = await this.accounts.findOne({ where: { id, agentId: actor.id, deletedAt: IsNull() } });
    if (!account) throw new NotFoundException('Payment account not found');
    await this.accounts.softRemove(account);
    await this.recordAudit(actor, 'AGENT_PAYMENT_ACCOUNT_DELETED', account, meta);
    return { id, deleted: true };
  }

  private async assertAgent(agentId: number) {
    const user = await this.accounts.manager.getRepository(User).findOne({ where: { id: agentId }, relations: ['role'] });
    if (!user || ![RoleName.AGENT, RoleName.STAR].includes(user.role?.name as RoleName)) throw new NotFoundException('Agent not found');
  }

  private recordAudit(actor: AuthenticatedUser, action: string, account: AgentPaymentAccount, meta: RequestMeta) {
    return this.audit.record({
      actorUserId: actor.id,
      action,
      module: 'agent_payment_accounts',
      description: `${action.replaceAll('_', ' ').toLowerCase()} #${account.id} (${account.methodType})`,
      newValues: { id: account.id, methodType: account.methodType, providerName: account.providerName, accountNumberLast4: account.accountNumber.slice(-4), isActive: account.isActive },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
  }
}
