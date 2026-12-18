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
import { AgentPaymentAccount } from '../../agent-payment-accounts/agent-payment-accounts.entity.js';
import { User } from '../../users/entities/user.entity.js';

export enum ReferralWithdrawalStatus {
  PENDING = 'PENDING',
  PROCESSING = 'PROCESSING',
  PAID = 'PAID',
  REJECTED = 'REJECTED',
  CANCELLED = 'CANCELLED',
}

export interface PaymentAccountSnapshot {
  id: number;
  methodType: string;
  providerName: string | null;
  accountHolderName: string;
  accountNumber: string;
  accountOwnership: string;
  bankName: string | null;
  bankAccountType: string | null;
  branchName: string | null;
  routingNumber: string | null;
  swiftCode: string | null;
}

@Entity('referral_withdrawals')
@Index('IDX_REFERRAL_WITHDRAWALS_AGENT_STATUS', ['agentId', 'status'])
@Index('IDX_REFERRAL_WITHDRAWALS_STATUS_CREATED', ['status', 'createdAt'])
export class ReferralWithdrawal {
  @PrimaryGeneratedColumn('increment')
  id: number;

  @Column({ name: 'agent_id', type: 'integer' })
  agentId: number;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'agent_id' })
  agent: User;

  @Column({ name: 'payment_account_id', type: 'integer', nullable: true })
  paymentAccountId: number | null;

  @ManyToOne(() => AgentPaymentAccount, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'payment_account_id' })
  paymentAccount: AgentPaymentAccount | null;

  @Column({ type: 'numeric', precision: 14, scale: 2 })
  amount: string;

  @Column({ name: 'payment_method', type: 'varchar', length: 50 })
  paymentMethod: string;

  @Column({ name: 'account_details', type: 'text' })
  accountDetails: string;

  @Column({ name: 'payment_account_snapshot', type: 'jsonb' })
  paymentAccountSnapshot: PaymentAccountSnapshot;

  @Column({
    type: 'varchar',
    length: 30,
    default: ReferralWithdrawalStatus.PENDING,
  })
  status: ReferralWithdrawalStatus;

  @Column({
    name: 'idempotency_key',
    type: 'varchar',
    length: 150,
    nullable: true,
    unique: true,
  })
  idempotencyKey: string | null;

  @Column({ name: 'payment_reference', type: 'varchar', length: 150, nullable: true })
  paymentReference: string | null;

  @Column({ name: 'proof_image_url', type: 'varchar', length: 500, nullable: true })
  proofImageUrl: string | null;

  @Column({ name: 'admin_id', type: 'integer', nullable: true })
  adminId: number | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'admin_id' })
  admin: User | null;

  @Column({ name: 'admin_remarks', type: 'text', nullable: true })
  adminRemarks: string | null;

  @Column({ name: 'request_date', type: 'timestamptz' })
  requestDate: Date;

  @Column({ name: 'processed_date', type: 'timestamptz', nullable: true })
  processedDate: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
