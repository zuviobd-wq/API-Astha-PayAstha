import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import {
  MfsLimitMode,
  MfsLimitResetPolicy,
} from '../../common/enums/investment.enum.js';
import { User } from '../../users/entities/user.entity.js';

@Entity('mfs_commission_settings')
@Index('IDX_MFS_SETTINGS_AGENT_ACTIVE', ['agentId', 'isActive'])
export class MfsCommissionSetting {
  @PrimaryGeneratedColumn('increment')
  id: number;

  /**
   * NULL = Global default setting for all agents;
   * Non-null = Individual rate & limit override for that specific agent.
   */
  @Column({ name: 'agent_id', type: 'integer', nullable: true, unique: true })
  agentId: number | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'agent_id' })
  agent: User | null;

  @Column({ name: 'cash_in_rate', type: 'numeric', precision: 5, scale: 2 })
  cashInRate: string;

  @Column({ name: 'cash_out_rate', type: 'numeric', precision: 5, scale: 2 })
  cashOutRate: string;

  @Column({
    name: 'min_transaction_amount',
    type: 'numeric',
    precision: 14,
    scale: 2,
    default: '100.00',
  })
  minTransactionAmount: string;

  @Column({
    name: 'max_transaction_amount',
    type: 'numeric',
    precision: 14,
    scale: 2,
    default: '50000.00',
  })
  maxTransactionAmount: string;

  @Column({
    name: 'daily_combined_limit',
    type: 'numeric',
    precision: 14,
    scale: 2,
    default: '100000.00',
  })
  dailyCombinedLimit: string;

  @Column({
    name: 'daily_cash_in_limit',
    type: 'numeric',
    precision: 14,
    scale: 2,
    nullable: true,
  })
  dailyCashInLimit: string | null;

  @Column({
    name: 'daily_cash_out_limit',
    type: 'numeric',
    precision: 14,
    scale: 2,
    nullable: true,
  })
  dailyCashOutLimit: string | null;

  @Column({
    name: 'limit_mode',
    type: 'varchar',
    length: 20,
    default: MfsLimitMode.COMBINED,
  })
  limitMode: MfsLimitMode;

  @Column({
    name: 'reset_policy',
    type: 'varchar',
    length: 20,
    default: MfsLimitResetPolicy.CALENDAR_DAY,
  })
  resetPolicy: MfsLimitResetPolicy;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean;

  @Column({ name: 'set_by', type: 'integer', nullable: true })
  setById: number | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'set_by' })
  setBy: User | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
