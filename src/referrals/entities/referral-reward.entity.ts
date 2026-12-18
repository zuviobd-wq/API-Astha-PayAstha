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
import { SecurityDepositPayment } from '../../security-deposits/entities/security-deposit-payment.entity.js';
import { User } from '../../users/entities/user.entity.js';

export enum ReferralRewardStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  CANCELLED = 'CANCELLED',
  REJECTED = 'REJECTED',
}

@Entity('referral_rewards')
@Index('UQ_REFERRAL_REWARDS_REFERRED_LEVEL', ['referredAgentId', 'referralLevel'], {
  unique: true,
})
@Index('IDX_REFERRAL_REWARDS_BENEFICIARY_STATUS', ['beneficiaryAgentId', 'status'])
@Index('IDX_REFERRAL_REWARDS_STATUS_CREATED', ['status', 'createdAt'])
@Index('IDX_REFERRAL_REWARDS_DEPOSIT_ID', ['securityDepositPaymentId'])
export class ReferralReward {
  @PrimaryGeneratedColumn('increment')
  id: number;

  @Column({ name: 'beneficiary_agent_id', type: 'integer' })
  beneficiaryAgentId: number;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'beneficiary_agent_id' })
  beneficiaryAgent: User;

  @Column({ name: 'referred_agent_id', type: 'integer' })
  referredAgentId: number;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'referred_agent_id' })
  referredAgent: User;

  @Column({ name: 'referral_level', type: 'smallint' })
  referralLevel: number;

  @Column({ name: 'bonus_amount', type: 'numeric', precision: 14, scale: 2 })
  bonusAmount: string;

  @Column({
    type: 'varchar',
    length: 20,
    default: ReferralRewardStatus.PENDING,
  })
  status: ReferralRewardStatus;

  @Column({ name: 'security_deposit_payment_id', type: 'integer', nullable: true })
  securityDepositPaymentId: number | null;

  @ManyToOne(() => SecurityDepositPayment, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'security_deposit_payment_id' })
  securityDepositPayment: SecurityDepositPayment | null;

  @Column({ name: 'approved_at', type: 'timestamptz', nullable: true })
  approvedAt: Date | null;

  @Column({ name: 'cancelled_at', type: 'timestamptz', nullable: true })
  cancelledAt: Date | null;

  @Column({ name: 'rejection_reason', type: 'text', nullable: true })
  rejectionReason: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
