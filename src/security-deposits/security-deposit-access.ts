import { ForbiddenException } from '@nestjs/common';
import type { DataSource, EntityManager } from 'typeorm';
import { User } from '../users/entities/user.entity.js';

export async function assertSecurityDepositApproved(source: DataSource | EntityManager, agentId: number): Promise<void> {
  const user = await source.getRepository(User).findOne({ where: { id: agentId } });
  if (!user?.securityDepositApprovedAt || Number(user.securityDepositAmount ?? 0) <= 0) {
    throw new ForbiddenException('Complete your security deposit payment and wait for admin approval before using agent services');
  }
}
