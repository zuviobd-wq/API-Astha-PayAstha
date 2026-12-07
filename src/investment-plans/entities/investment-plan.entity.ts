import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { PlanStatus } from '../../common/enums/investment.enum.js';
import { User } from '../../users/entities/user.entity.js';

@Entity('investment_plans')
@Index('IDX_INVESTMENT_PLANS_STATUS', ['status'])
export class InvestmentPlan {
  @PrimaryGeneratedColumn('increment')
  id: number;

  @Column({ type: 'varchar', length: 150 })
  name: string;

  @Column({
    name: 'investment_amount',
    type: 'numeric',
    precision: 14,
    scale: 2,
  })
  investmentAmount: string;

  @Column({ name: 'min_amount', type: 'numeric', precision: 14, scale: 2 })
  minAmount: string;

  @Column({ name: 'max_amount', type: 'numeric', precision: 14, scale: 2 })
  maxAmount: string;

  @Column({
    name: 'daily_commission_rate',
    type: 'numeric',
    precision: 5,
    scale: 2,
  })
  dailyCommissionRate: string;

  @Column({ name: 'duration_days', type: 'integer' })
  durationDays: number;

  @Column({ type: 'text' })
  description: string;

  @Column({ name: 'terms_and_conditions', type: 'text' })
  termsAndConditions: string;

  @Column({ type: 'varchar', length: 30, default: PlanStatus.ACTIVE })
  status: PlanStatus;

  @Column({ name: 'created_by', type: 'integer', nullable: true })
  createdById: number | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'created_by' })
  createdBy: User | null;

  @Column({ name: 'updated_by', type: 'integer', nullable: true })
  updatedById: number | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'updated_by' })
  updatedBy: User | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt: Date | null;
}
