import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { UserStatus } from '../../common/enums/user-status.enum.js';
import { AgentCategory } from '../../common/enums/agent-category.enum.js';
import { Role } from '../../roles/entities/role.entity.js';

@Entity('users')
@Index('IDX_USERS_ROLE_ID', ['roleId'])
@Index('IDX_USERS_STATUS', ['status'])
@Index('IDX_USERS_REFERRED_BY_AGENT_ID', ['referredByAgentId'])
@Index('UQ_USERS_REFERRAL_CODE', ['referralCode'], {
  unique: true,
  where: '"referral_code" IS NOT NULL',
})
export class User {
  @PrimaryGeneratedColumn('increment')
  id: number;

  @Column({ name: 'full_name', type: 'varchar', length: 150 })
  fullName: string;

  @Column({ type: 'varchar', length: 255, unique: true })
  email: string;

  @Column({ type: 'varchar', length: 30, nullable: true, unique: true })
  phone: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  telegram: string | null;

  @Column({ type: 'varchar', length: 255, select: false })
  password: string;

  @Column({ name: 'profile_image', type: 'varchar', length: 500, nullable: true })
  profileImage: string | null;

  @Column({ name: 'nid_number', type: 'varchar', length: 50, nullable: true, unique: true })
  nidNumber: string | null;

  @Column({ name: 'nid_front_image', type: 'bytea', nullable: true, select: false })
  nidFrontImage: Buffer | null;

  @Column({ name: 'nid_front_image_mime_type', type: 'varchar', length: 50, nullable: true })
  nidFrontImageMimeType: string | null;

  @Column({ name: 'nid_back_image', type: 'bytea', nullable: true, select: false })
  nidBackImage: Buffer | null;

  @Column({ name: 'nid_back_image_mime_type', type: 'varchar', length: 50, nullable: true })
  nidBackImageMimeType: string | null;

  @Column({ name: 'business_name', type: 'varchar', length: 150, nullable: true })
  businessName: string | null;

  @Column({ name: 'agent_category', type: 'varchar', length: 1, nullable: true })
  agentCategory: AgentCategory | null;

  @Column({ name: 'agent_category_id', type: 'integer', nullable: true })
  agentCategoryId: number | null;

  @Column({ name: 'custom_daily_commission_rate', type: 'numeric', precision: 5, scale: 2, nullable: true })
  customDailyCommissionRate: string | null;

  @Column({ name: 'custom_cash_in_rate', type: 'numeric', precision: 5, scale: 2, nullable: true })
  customCashInRate: string | null;

  @Column({ name: 'custom_cash_out_rate', type: 'numeric', precision: 5, scale: 2, nullable: true })
  customCashOutRate: string | null;

  @Column({ name: 'security_deposit_amount', type: 'numeric', precision: 14, scale: 2, nullable: true })
  securityDepositAmount: string | null;

  @Column({ name: 'security_deposit_approved_at', type: 'timestamptz', nullable: true })
  securityDepositApprovedAt: Date | null;

  @Column({ name: 'referral_code', type: 'varchar', length: 20, nullable: true })
  referralCode: string | null;

  @Column({ name: 'referred_by_agent_id', type: 'integer', nullable: true })
  referredByAgentId: number | null;

  @ManyToOne(() => User, (user) => user.directReferrals, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'referred_by_agent_id' })
  referredByAgent: User | null;

  @OneToMany(() => User, (user) => user.referredByAgent)
  directReferrals: User[];

  @Column({ name: 'referral_created_at', type: 'timestamptz', nullable: true })
  referralCreatedAt: Date | null;

  @Column({ type: 'text', nullable: true })
  address: string | null;

  @Column({ name: 'role_id', type: 'integer' })
  roleId: number;

  @ManyToOne(() => Role, (role) => role.users, { eager: false })
  @JoinColumn({ name: 'role_id' })
  role: Role;

  @Column({
    type: 'varchar',
    length: 30,
    default: UserStatus.ACTIVE,
  })
  status: UserStatus;

  @Column({ name: 'is_email_verified', type: 'boolean', default: false })
  isEmailVerified: boolean;

  @Column({ name: 'failed_login_attempts', type: 'int', default: 0, select: false })
  failedLoginAttempts: number;

  @Column({ name: 'locked_until', type: 'timestamptz', nullable: true, select: false })
  lockedUntil: Date | null;

  @Column({ name: 'last_login_at', type: 'timestamptz', nullable: true })
  lastLoginAt: Date | null;

  @Column({ name: 'last_login_ip', type: 'varchar', length: 45, nullable: true })
  lastLoginIp: string | null;

  @Column({ name: 'last_login_user_agent', type: 'text', nullable: true })
  lastLoginUserAgent: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @Column({ name: 'created_by', type: 'integer', nullable: true })
  createdById: number | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'created_by' })
  createdBy: User | null;

  @Column({ name: 'created_ip', type: 'varchar', length: 45, nullable: true })
  createdIp: string | null;

  @Column({ name: 'created_user_agent', type: 'text', nullable: true })
  createdUserAgent: string | null;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @Column({ name: 'updated_by', type: 'integer', nullable: true })
  updatedById: number | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'updated_by' })
  updatedBy: User | null;

  @Column({ name: 'updated_ip', type: 'varchar', length: 45, nullable: true })
  updatedIp: string | null;

  @Column({ name: 'updated_user_agent', type: 'text', nullable: true })
  updatedUserAgent: string | null;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt: Date | null;

  @OneToMany('UserPermission', 'user')
  userPermissions: unknown[];

  @OneToMany('RefreshSession', 'user')
  refreshSessions: unknown[];
}
