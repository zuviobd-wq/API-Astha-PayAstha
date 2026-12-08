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
@Index('IDX_AGENT_TRANSACTIONS_STATUS_CREATED', ['status', 'createdAt'])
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

  @Column({ name: 'payout_method', type: 'varchar', length: 30, nullable: true })
  payoutMethod: string | null;

  @Column({ name: 'account_holder_name', type: 'varchar', length: 150, nullable: true })
  accountHolderName: string | null;

  @Column({ name: 'account_number', type: 'varchar', length: 80, nullable: true })
  accountNumber: string | null;

  @Column({ name: 'bank_name', type: 'varchar', length: 150, nullable: true })
  bankName: string | null;

  @Column({ name: 'limit_at_request', type: 'numeric', precision: 14, scale: 2, nullable: true })
  limitAtRequest: string | null;

  @Column({ name: 'remaining_limit_at_request', type: 'numeric', precision: 14, scale: 2, nullable: true })
  remainingLimitAtRequest: string | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @Column({
    type: 'varchar',
    length: 30,
    default: AgentTransactionStatus.PENDING,
  })
  status: AgentTransactionStatus;

  @Column({ name: 'processed_at', type: 'timestamptz', nullable: true })
  processedAt: Date | null;

  @Column({ name: 'processed_by_id', type: 'integer', nullable: true })
  processedById: number | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'processed_by_id' })
  processedBy: User | null;

  @Column({ name: 'payout_reference', type: 'varchar', length: 150, nullable: true })
  payoutReference: string | null;

  @Column({ name: 'admin_remarks', type: 'text', nullable: true })
  adminRemarks: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
