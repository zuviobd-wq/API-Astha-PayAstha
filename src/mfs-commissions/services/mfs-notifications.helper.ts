import { NotFoundException } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import { AgentNotification } from '../entities/agent-notification.entity.js';

export async function fetchAgentNotifications(
  dataSource: DataSource,
  agentId: number,
  limit = 50,
) {
  return dataSource.getRepository(AgentNotification).find({
    where: { agentId },
    relations: ['transaction', 'transaction.category', 'transaction.paymentMethod'],
    order: { createdAt: 'DESC', id: 'DESC' },
    take: Math.min(100, Math.max(1, limit)),
  });
}

export async function fetchAgentNotificationHistory(
  dataSource: DataSource,
  agentId: number,
  page = 1,
  limit = 20,
) {
  const safePage = Math.max(1, Math.trunc(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Math.trunc(limit) || 20));
  const [items, total] = await dataSource
    .getRepository(AgentNotification)
    .findAndCount({
      where: { agentId },
      relations: ['transaction', 'transaction.category', 'transaction.paymentMethod'],
      order: { createdAt: 'DESC', id: 'DESC' },
      skip: (safePage - 1) * safeLimit,
      take: safeLimit,
    });
  return {
    items,
    meta: {
      total,
      page: safePage,
      limit: safeLimit,
      totalPages: Math.ceil(total / safeLimit),
    },
  };
}

export async function markAgentNotificationAsRead(
  dataSource: DataSource,
  agentId: number,
  notificationId: number,
) {
  const repo = dataSource.getRepository(AgentNotification);
  const notification = await repo.findOne({
    where: { id: notificationId, agentId },
  });
  if (!notification) {
    throw new NotFoundException('Notification not found');
  }
  if (!notification.isRead) {
    notification.isRead = true;
    await repo.save(notification);
  }
  return notification;
}
