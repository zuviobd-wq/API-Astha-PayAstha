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

export type AgentBalanceEntryType =
  | 'CASH_IN_CREDIT'
  | 'CASH_OUT_RESERVED'
  | 'CASH_OUT_SETTLEMENT'
  | 'CASH_OUT_RELEASE'
  | 'CASH_IN_REVERSAL'
  | 'CASH_OUT_REVERSAL'
  | 'ADMIN_CASH_IN'
  | 'ADMIN_CASH_OUT';

@Entity('agent_balance_ledger')
@Index('UQ_AGENT_BALANCE_LEDGER_TRANSACTION_TYPE', ['mfsTransactionId', 'entryType'], { unique: true })
@Index('IDX_AGENT_BALANCE_LEDGER_AGENT_CREATED', ['agentId', 'createdAt'])
export class AgentBalanceLedger {
  @PrimaryGeneratedColumn('increment')
  id: number;

  @Column({ name: 'agent_id', type: 'integer' })
  agentId: number;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'agent_id' })
  agent: User;

  @Column({ name: 'mfs_transaction_id', type: 'integer' })
  mfsTransactionId: number;

  @ManyToOne(() => MfsTransaction, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'mfs_transaction_id' })
  mfsTransaction: MfsTransaction;

  @Column({ name: 'entry_type', type: 'varchar', length: 40 })
  entryType: AgentBalanceEntryType;

  @Column({ type: 'numeric', precision: 14, scale: 2 })
  amount: string;

  @Column({ name: 'balance_before', type: 'numeric', precision: 14, scale: 2 })
  balanceBefore: string;

  @Column({ name: 'balance_after', type: 'numeric', precision: 14, scale: 2 })
  balanceAfter: string;

  @Column({ name: 'reserved_before', type: 'numeric', precision: 14, scale: 2 })
  reservedBefore: string;

  @Column({ name: 'reserved_after', type: 'numeric', precision: 14, scale: 2 })
  reservedAfter: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
