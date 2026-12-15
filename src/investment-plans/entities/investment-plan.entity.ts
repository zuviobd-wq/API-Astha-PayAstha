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
import { CategoryTier } from '../../common/enums/category-tier.enum.js';
import { User } from '../../users/entities/user.entity.js';

@Entity('investment_plans')
@Index('IDX_INVESTMENT_PLANS_STATUS', ['status'])
@Index('UQ_INVESTMENT_PLANS_SLUG', ['slug'], { unique: true })
@Index('IDX_INVESTMENT_PLANS_HOME_ORDER', ['status', 'isHomepageVisible', 'displayOrder'])
export class InvestmentPlan {
  @PrimaryGeneratedColumn('increment')
  id: number;

  @Column({ type: 'varchar', length: 150 })
  name: string;

  @Column({ type: 'varchar', length: 180, default: '' })
  slug: string;

  @Column({ name: 'category_tier', type: 'varchar', length: 1, default: CategoryTier.A })
  categoryTier: CategoryTier;

  @Column({ name: 'short_description', type: 'text', default: '' })
  shortDescription: string;

  @Column({ name: 'full_description', type: 'text', default: '' })
  fullDescription: string;

  @Column({ name: 'thumbnail_image', type: 'varchar', length: 500, nullable: true })
  thumbnailImage: string | null;

  @Column({ name: 'banner_image', type: 'varchar', length: 500, nullable: true })
  bannerImage: string | null;

  @Column({ name: 'cash_in_rate', type: 'numeric', precision: 5, scale: 2, default: '1.00' })
  cashInRate: string;

  @Column({ name: 'cash_out_rate', type: 'numeric', precision: 5, scale: 2, default: '0.50' })
  cashOutRate: string;

  @Column({ name: 'display_order', type: 'integer', default: 0 })
  displayOrder: number;

  @Column({ name: 'is_homepage_visible', type: 'boolean', default: true })
  isHomepageVisible: boolean;

  @Column({ name: 'badge_text', type: 'varchar', length: 60, nullable: true })
  badgeText: string | null;

  @Column({ name: 'daily_limit_label', type: 'varchar', length: 120, nullable: true })
  dailyLimitLabel: string | null;

  @Column({ name: 'processing_time', type: 'varchar', length: 100, nullable: true })
  processingTime: string | null;

  @Column({ name: 'payout_schedule', type: 'varchar', length: 120, nullable: true })
  payoutSchedule: string | null;

  @Column({ name: 'supported_channels', type: 'jsonb', default: () => "'[]'" })
  supportedChannels: string[];

  @Column({ name: 'highlights', type: 'jsonb', default: () => "'[]'" })
  highlights: string[];

  @Column({ name: 'eligibility_note', type: 'text', nullable: true })
  eligibilityNote: string | null;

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

  @Column({ name: 'security_deposit_amount', type: 'numeric', precision: 14, scale: 2, default: '0.00' })
  securityDepositAmount: string;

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
