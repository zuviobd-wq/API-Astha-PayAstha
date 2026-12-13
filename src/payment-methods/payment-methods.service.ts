import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import { PlanStatus } from '../common/enums/investment.enum.js';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface.js';
import type { RequestMeta } from '../permissions/permissions.service.js';
import type {
  CreatePaymentMethodDto,
  UpdatePaymentMethodDto,
} from './dto/payment-method.dto.js';
import { PaymentMethod } from './entities/payment-method.entity.js';

@Injectable()
export class PaymentMethodsService {
  constructor(
    @InjectRepository(PaymentMethod)
    private readonly paymentMethodRepo: Repository<PaymentMethod>,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  async findAll(includeInactive = false): Promise<PaymentMethod[]> {
    return this.paymentMethodRepo.find({
      where: includeInactive
        ? { deletedAt: IsNull() }
        : { status: PlanStatus.ACTIVE, deletedAt: IsNull() },
      order: { createdAt: 'DESC' },
    });
  }

  async findOneActive(id: number): Promise<PaymentMethod> {
    const method = await this.paymentMethodRepo.findOne({
      where: { id, status: PlanStatus.ACTIVE, deletedAt: IsNull() },
    });
    if (!method) {
      throw new NotFoundException('Active payment method not found');
    }
    return method;
  }

  async create(
    actor: AuthenticatedUser,
    dto: CreatePaymentMethodDto,
    meta: RequestMeta,
  ): Promise<PaymentMethod> {
    const entity = this.paymentMethodRepo.create({
      ...dto,
      methodName: dto.methodName.trim(),
      accountHolderName: dto.accountHolderName.trim(),
      accountNumber: dto.accountNumber.trim(),
      accountType: dto.accountType.trim(),
      bankName: dto.bankName?.trim() || null,
      branchName: dto.branchName?.trim() || null,
      instructions: dto.instructions?.trim() ?? '',
      qrCodeUrl: dto.qrCodeUrl?.trim() || null,
      logoImageUrl: dto.logoImageUrl?.trim() || null,
      status: dto.status ?? PlanStatus.ACTIVE,
      createdById: actor.id,
      updatedById: actor.id,
    });
    const saved = await this.paymentMethodRepo.save(entity);

    await this.auditLogsService.record({
      actorUserId: actor.id,
      action: 'PAYMENT_METHOD_CREATED',
      module: 'payment_methods',
      description: `Created payment method ${saved.methodName} (${saved.accountNumber})`,
      newValues: { id: saved.id, methodName: saved.methodName, status: saved.status },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return saved;
  }

  async update(
    actor: AuthenticatedUser,
    id: number,
    dto: UpdatePaymentMethodDto,
    meta: RequestMeta,
  ): Promise<PaymentMethod> {
    const existing = await this.paymentMethodRepo.findOne({
      where: { id, deletedAt: IsNull() },
    });
    if (!existing) {
      throw new NotFoundException('Payment method not found');
    }

    const oldValues = {
      methodName: existing.methodName,
      accountNumber: existing.accountNumber,
      status: existing.status,
    };

    Object.assign(existing, dto, { updatedById: actor.id });
    const saved = await this.paymentMethodRepo.save(existing);

    await this.auditLogsService.record({
      actorUserId: actor.id,
      action: 'PAYMENT_METHOD_UPDATED',
      module: 'payment_methods',
      description: `Updated payment method #${saved.id}`,
      oldValues,
      newValues: {
        methodName: saved.methodName,
        accountNumber: saved.accountNumber,
        status: saved.status,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return saved;
  }

  async remove(
    actor: AuthenticatedUser,
    id: number,
    meta: RequestMeta,
  ): Promise<{ id: number; deleted: boolean }> {
    const existing = await this.paymentMethodRepo.findOne({
      where: { id, deletedAt: IsNull() },
    });
    if (!existing) {
      throw new NotFoundException('Payment method not found');
    }

    existing.updatedById = actor.id;
    existing.status = PlanStatus.INACTIVE;
    await this.paymentMethodRepo.save(existing);
    await this.paymentMethodRepo.softDelete(existing.id);

    await this.auditLogsService.record({
      actorUserId: actor.id,
      action: 'PAYMENT_METHOD_DELETED',
      module: 'payment_methods',
      description: `Deleted payment method #${existing.id} (${existing.methodName})`,
      oldValues: { id: existing.id, methodName: existing.methodName },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return { id: existing.id, deleted: true };
  }
}
