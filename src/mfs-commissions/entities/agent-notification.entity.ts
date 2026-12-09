import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from '../../users/entities/user.entity.js';
import { MfsTransaction } from './mfs-transaction.entity.js';

@Entity('agent_notifications')
@Index('UQ_AGENT_NOTIFICATION_TRANSACTION_TYPE', ['mfsTransactionId', 'notificationType'], { unique: true })
@Index('IDX_AGENT_NOTIFICATIONS_AGENT_UNREAD', ['agentId', 'isRead', 'createdAt'])
export class AgentNotification {
  @PrimaryGeneratedColumn('increment')
  id: number;

  @Column({ name: 'agent_id', type: 'integer' })
  agentId: number;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'agent_id' })
  agent: User;

  @Column({ name: 'mfs_transaction_id', type: 'integer' })
  mfsTransactionId: number;

  @ManyToOne(() => MfsTransaction, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'mfs_transaction_id' })
  transaction: MfsTransaction;

  @Column({ name: 'notification_type', type: 'varchar', length: 40 })
  notificationType: string;

  @Column({ type: 'varchar', length: 150 })
  title: string;

  @Column({ type: 'text' })
  message: string;

  @Column({ name: 'is_read', type: 'boolean', default: false })
  isRead: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
