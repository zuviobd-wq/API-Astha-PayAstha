import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { AgentTransactionStatus } from '../../common/enums/investment.enum.js';
import { User } from '../../users/entities/user.entity.js';

@Entity('agent_transactions')
@Index('IDX_AGENT_TRANSACTIONS_AGENT_CREATED', ['agentId', 'createdAt'])
export class AgentTransaction {
  @PrimaryGeneratedColumn('increment')
  id: number;

  @Column({ name: 'agent_id', type: 'integer' })
  agentId: number;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'agent_id' })
  agent: User;

  @Column({ type: 'numeric', precision: 14, scale: 2 })
  amount: string;

  @Column({ name: 'transaction_type', type: 'varchar', length: 50 })
  transactionType: string;

  @Column({ name: 'reference_number', type: 'varchar', length: 150, unique: true })
  referenceNumber: string;

  @Column({ name: 'idempotency_key', type: 'varchar', length: 150, nullable: true, unique: true })
  idempotencyKey: string | null;

  @Column({ name: 'recipient_info', type: 'varchar', length: 255, nullable: true })
  recipientInfo: string | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @Column({
    type: 'varchar',
    length: 30,
    default: AgentTransactionStatus.COMPLETED,
  })
  status: AgentTransactionStatus;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
