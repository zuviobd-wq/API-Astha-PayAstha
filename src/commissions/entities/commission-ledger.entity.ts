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
  CommissionModelType,
  LedgerEntryType,
} from '../../common/enums/investment.enum.js';
import { User } from '../../users/entities/user.entity.js';

@Entity('commission_ledger')
@Index('IDX_COMMISSION_LEDGER_AGENT_CREATED', ['agentId', 'createdAt'])
export class CommissionLedger {
  @PrimaryGeneratedColumn('increment')
  id: number;

  @Column({ name: 'agent_id', type: 'integer' })
  agentId: number;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'agent_id' })
  agent: User;

  @Column({
    name: 'commission_model',
    type: 'varchar',
    length: 20,
    default: CommissionModelType.FIXED,
  })
  commissionModel: CommissionModelType;

  @Column({ name: 'entry_type', type: 'varchar', length: 40 })
  entryType: LedgerEntryType;

  @Column({ type: 'numeric', precision: 14, scale: 2 })
  amount: string;

  @Column({ name: 'balance_after', type: 'numeric', precision: 14, scale: 2 })
  balanceAfter: string;

  @Column({ name: 'reference_type', type: 'varchar', length: 40 })
  referenceType: string;

  @Column({ name: 'reference_id', type: 'integer' })
  referenceId: number;

  @Column({ type: 'text' })
  description: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
