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
  MfsChannelCode,
  MfsTransactionStatus,
  MfsTransactionType,
  MfsVerificationStatus,
} from '../../common/enums/investment.enum.js';
import { User } from '../../users/entities/user.entity.js';
import { InvestmentPlan } from '../../investment-plans/entities/investment-plan.entity.js';
import { PaymentChannel } from './payment-channel.entity.js';
import { PaymentMethod } from '../../payment-methods/entities/payment-method.entity.js';

@Entity('mfs_transactions')
@Index('IDX_MFS_TX_AGENT_DATE_TYPE', ['agentId', 'transactionDate', 'transactionType'])
@Index('IDX_MFS_TX_STATUS_VERIFICATION', ['status', 'verificationStatus'])
@Index('IDX_MFS_TX_CATEGORY_CREATED', ['categoryId', 'createdAt'])
@Index('IDX_MFS_TX_ADMIN_CASH_REQUEST', [
  'isAdminCashOperationRequest',
  'status',
  'deadlineAt',
  'agentId',
])
export class MfsTransaction {
  @PrimaryGeneratedColumn('increment')
  id: number;

  @Column({ name: 'transaction_code', type: 'varchar', length: 60, unique: true })
  transactionCode: string;

  @Column({ name: 'agent_id', type: 'integer' })
  agentId: number;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'agent_id' })
  agent: User;

  @Column({ name: 'payment_channel_id', type: 'integer', nullable: true })
  paymentChannelId: number | null;

  @ManyToOne(() => PaymentChannel, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'payment_channel_id' })
  paymentChannel: PaymentChannel | null;

  @Column({ name: 'payment_method_id', type: 'integer', nullable: true })
  paymentMethodId: number | null;

  @ManyToOne(() => PaymentMethod, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'payment_method_id' })
  paymentMethod: PaymentMethod | null;

  @Column({ name: 'category_id', type: 'integer', nullable: true })
  categoryId: number | null;

  @ManyToOne(() => InvestmentPlan, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'category_id' })
  category: InvestmentPlan | null;

  @Column({ name: 'category_tier_snapshot', type: 'varchar', length: 1, nullable: true })
  categoryTierSnapshot: string | null;

  @Column({ name: 'sender_account_number', type: 'varchar', length: 80, nullable: true })
  senderAccountNumber: string | null;

  @Column({ name: 'payment_screenshot_url', type: 'varchar', length: 500, nullable: true })
  paymentScreenshotUrl: string | null;

  @Column({ name: 'is_admin_cash_operation_request', type: 'boolean', default: false })
  isAdminCashOperationRequest: boolean;

  @Column({ name: 'destination_payment_number', type: 'varchar', length: 80, nullable: true })
  destinationPaymentNumber: string | null;

  @Column({ name: 'destination_payment_method_name', type: 'varchar', length: 120, nullable: true })
  destinationPaymentMethodName: string | null;

  @Column({ name: 'destination_account_holder', type: 'varchar', length: 150, nullable: true })
  destinationAccountHolder: string | null;

  @Column({ name: 'payment_instructions', type: 'text', nullable: true })
  paymentInstructions: string | null;

  @Column({ name: 'commission_note', type: 'text', nullable: true })
  commissionNote: string | null;

  @Column({ name: 'deadline_at', type: 'timestamptz', nullable: true })
  deadlineAt: Date | null;

  @Column({ name: 'proof_submitted_at', type: 'timestamptz', nullable: true })
  proofSubmittedAt: Date | null;

  @Column({ name: 'proof_message_id', type: 'integer', nullable: true })
  proofMessageId: number | null;

  @Column({ name: 'performed_by_id', type: 'integer', nullable: true })
  performedById: number | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'performed_by_id' })
  performedBy: User | null;

  @Column({ name: 'requires_agent_acknowledgement', type: 'boolean', default: false })
  requiresAgentAcknowledgement: boolean;

  @Column({ name: 'agent_acknowledged_at', type: 'timestamptz', nullable: true })
  agentAcknowledgedAt: Date | null;

  @Column({ name: 'cycle_number', type: 'integer', default: 0 })
  cycleNumber: number;

  @Column({ name: 'balance_before', type: 'numeric', precision: 14, scale: 2, nullable: true })
  balanceBefore: string | null;

  @Column({ name: 'balance_after', type: 'numeric', precision: 14, scale: 2, nullable: true })
  balanceAfter: string | null;

  @Column({ name: 'rejection_reason', type: 'text', nullable: true })
  rejectionReason: string | null;

  @Column({ name: 'channel_code', type: 'varchar', length: 30 })
  channelCode: MfsChannelCode | string;

  @Column({ name: 'transaction_type', type: 'varchar', length: 20 })
  transactionType: MfsTransactionType;

  @Column({ type: 'numeric', precision: 14, scale: 2 })
  amount: string;

  @Column({ name: 'external_reference_id', type: 'varchar', length: 150, unique: true })
  externalReferenceId: string;

  @Column({ name: 'customer_reference', type: 'varchar', length: 150, nullable: true })
  customerReference: string | null;

  @Column({ name: 'transaction_date', type: 'timestamptz' })
  transactionDate: Date;

  @Column({
    name: 'verification_status',
    type: 'varchar',
    length: 30,
    default: MfsVerificationStatus.UNVERIFIED,
  })
  verificationStatus: MfsVerificationStatus;

  @Column({
    type: 'varchar',
    length: 30,
    default: MfsTransactionStatus.PENDING,
  })
  status: MfsTransactionStatus;

  @Column({
    name: 'commission_rate',
    type: 'numeric',
    precision: 5,
    scale: 2,
    default: '0.00',
  })
  commissionRate: string;

  @Column({
    name: 'commission_amount',
    type: 'numeric',
    precision: 14,
    scale: 2,
    default: '0.00',
  })
  commissionAmount: string;

  @Column({ name: 'commission_generated', type: 'boolean', default: false })
  commissionGenerated: boolean;

  @Column({ name: 'verified_by', type: 'integer', nullable: true })
  verifiedById: number | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'verified_by' })
  verifiedBy: User | null;

  @Column({ name: 'verified_at', type: 'timestamptz', nullable: true })
  verifiedAt: Date | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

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

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
