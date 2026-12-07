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
import { InvestmentStatus } from '../../common/enums/investment.enum.js';
import { InvestmentPlan } from '../../investment-plans/entities/investment-plan.entity.js';
import { PaymentMethod } from '../../payment-methods/entities/payment-method.entity.js';
import { User } from '../../users/entities/user.entity.js';

@Entity('investments')
@Index('IDX_INVESTMENTS_AGENT_STATUS', ['agentId', 'status'])
@Index('IDX_INVESTMENTS_STATUS', ['status'])
export class Investment {
  @PrimaryGeneratedColumn('increment')
  id: number;

  @Column({ name: 'agent_id', type: 'integer' })
  agentId: number;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'agent_id' })
  agent: User;

  @Column({ name: 'plan_id', type: 'integer' })
  planId: number;

  @ManyToOne(() => InvestmentPlan, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'plan_id' })
  plan: InvestmentPlan;

  @Column({ name: 'payment_method_id', type: 'integer' })
  paymentMethodId: number;

  @ManyToOne(() => PaymentMethod, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'payment_method_id' })
  paymentMethod: PaymentMethod;

  @Column({ type: 'numeric', precision: 14, scale: 2 })
  amount: string;

  @Column({
    name: 'daily_commission_rate',
    type: 'numeric',
    precision: 5,
    scale: 2,
  })
  dailyCommissionRate: string;

  @Column({ name: 'transaction_id', type: 'varchar', length: 150, unique: true })
  transactionId: string;

  @Column({
    name: 'payment_screenshot_url',
    type: 'varchar',
    length: 500,
    nullable: true,
  })
  paymentScreenshotUrl: string | null;

  @Column({ type: 'varchar', length: 30, default: InvestmentStatus.PENDING })
  status: InvestmentStatus;

  @Column({ name: 'approved_by', type: 'integer', nullable: true })
  approvedById: number | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'approved_by' })
  approvedBy: User | null;

  @Column({ name: 'approved_at', type: 'timestamptz', nullable: true })
  approvedAt: Date | null;

  @Column({ name: 'commission_start_at', type: 'timestamptz', nullable: true })
  commissionStartAt: Date | null;

  @Column({ name: 'expires_at', type: 'timestamptz', nullable: true })
  expiresAt: Date | null;

  @Column({ name: 'rejection_reason', type: 'text', nullable: true })
  rejectionReason: string | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
