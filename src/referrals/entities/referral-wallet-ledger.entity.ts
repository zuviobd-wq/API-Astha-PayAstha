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
import { ReferralReward } from './referral-reward.entity.js';
import { ReferralWithdrawal } from './referral-withdrawal.entity.js';

export type ReferralWalletEntryType =
  | 'REFERRAL_BONUS_CREDIT'
  | 'WITHDRAWAL_RESERVE'
  | 'WITHDRAWAL_PAID'
  | 'WITHDRAWAL_RELEASE'
  | 'ADMIN_ADJUSTMENT';

@Entity('referral_wallet_ledger')
@Index('IDX_REFERRAL_LEDGER_AGENT_CREATED', ['agentId', 'createdAt'])
@Index('UQ_REFERRAL_LEDGER_REWARD_CREDIT', ['referralRewardId', 'entryType'], {
  unique: true,
  where: '"referral_reward_id" IS NOT NULL',
})
@Index(
  'UQ_REFERRAL_LEDGER_WITHDRAWAL_TYPE',
  ['referralWithdrawalId', 'entryType'],
  {
    unique: true,
    where: '"referral_withdrawal_id" IS NOT NULL',
  },
)
export class ReferralWalletLedger {
  @PrimaryGeneratedColumn('increment')
  id: number;

  @Column({ name: 'agent_id', type: 'integer' })
  agentId: number;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'agent_id' })
  agent: User;

  @Column({ name: 'entry_type', type: 'varchar', length: 40 })
  entryType: ReferralWalletEntryType;

  @Column({ name: 'referral_reward_id', type: 'integer', nullable: true })
  referralRewardId: number | null;

  @ManyToOne(() => ReferralReward, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'referral_reward_id' })
  referralReward: ReferralReward | null;

  @Column({ name: 'referral_withdrawal_id', type: 'integer', nullable: true })
  referralWithdrawalId: number | null;

  @ManyToOne(() => ReferralWithdrawal, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'referral_withdrawal_id' })
  referralWithdrawal: ReferralWithdrawal | null;

  @Column({ type: 'numeric', precision: 14, scale: 2 })
  amount: string;

  @Column({ name: 'available_before', type: 'numeric', precision: 14, scale: 2 })
  availableBefore: string;

  @Column({ name: 'available_after', type: 'numeric', precision: 14, scale: 2 })
  availableAfter: string;

  @Column({ name: 'reserved_before', type: 'numeric', precision: 14, scale: 2 })
  reservedBefore: string;

  @Column({ name: 'reserved_after', type: 'numeric', precision: 14, scale: 2 })
  reservedAfter: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ name: 'performed_by_id', type: 'integer', nullable: true })
  performedById: number | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'performed_by_id' })
  performedBy: User | null;

  @Column({
    name: 'idempotency_key',
    type: 'varchar',
    length: 150,
    nullable: true,
    unique: true,
  })
  idempotencyKey: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
