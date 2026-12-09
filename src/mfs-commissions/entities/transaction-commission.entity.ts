import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import {
  CommissionStatus,
  MfsChannelCode,
  MfsTransactionType,
} from '../../common/enums/investment.enum.js';
import { User } from '../../users/entities/user.entity.js';
import { MfsTransaction } from './mfs-transaction.entity.js';

@Entity('transaction_commissions')
@Index('IDX_TX_COMM_AGENT_DATE', ['agentId', 'commissionDate'])
export class TransactionCommission {
  @PrimaryGeneratedColumn('increment')
  id: number;

  @Column({ name: 'agent_id', type: 'integer' })
  agentId: number;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'agent_id' })
  agent: User;

  /**
   * UNIQUE constraint enforces max 1 commission record per MFS transaction.
   */
  @Column({ name: 'mfs_transaction_id', type: 'integer', unique: true })
  mfsTransactionId: number;

  @ManyToOne(() => MfsTransaction, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'mfs_transaction_id' })
  mfsTransaction: MfsTransaction;

  @Column({ name: 'transaction_type', type: 'varchar', length: 20 })
  transactionType: MfsTransactionType;

  @Column({ name: 'channel_code', type: 'varchar', length: 30 })
  channelCode: MfsChannelCode | string;

  @Column({ name: 'transaction_amount', type: 'numeric', precision: 14, scale: 2 })
  transactionAmount: string;

  @Column({ name: 'commission_rate', type: 'numeric', precision: 5, scale: 2 })
  commissionRate: string;

  @Column({ name: 'commission_amount', type: 'numeric', precision: 14, scale: 2 })
  commissionAmount: string;

  @Column({ name: 'commission_date', type: 'date' })
  commissionDate: string;

  @Column({
    type: 'varchar',
    length: 20,
    default: CommissionStatus.AVAILABLE,
  })
  status: CommissionStatus;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
