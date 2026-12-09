import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

export enum SecurityDepositStatus { PENDING = 'PENDING', APPROVED = 'APPROVED', REJECTED = 'REJECTED' }

@Entity('security_deposit_payments')
@Index('IDX_SECURITY_DEPOSIT_AGENT_CREATED', ['agentId', 'createdAt'])
@Index('IDX_SECURITY_DEPOSIT_STATUS', ['status'])
export class SecurityDepositPayment {
  @PrimaryGeneratedColumn('increment') id: number;
  @Column({ name: 'agent_id', type: 'integer' }) agentId: number;
  @Column({ name: 'category_id', type: 'integer' }) categoryId: number;
  @Column({ name: 'category_name', type: 'varchar', length: 150 }) categoryName: string;
  @Column({ name: 'category_tier', type: 'varchar', length: 1 }) categoryTier: string;
  @Column({ name: 'deposit_min_snapshot', type: 'numeric', precision: 14, scale: 2 }) depositMinSnapshot: string;
  @Column({ name: 'deposit_max_snapshot', type: 'numeric', precision: 14, scale: 2 }) depositMaxSnapshot: string;
  @Column({ type: 'numeric', precision: 14, scale: 2 }) amount: string;
  @Column({ name: 'payment_method_id', type: 'integer' }) paymentMethodId: number;
  @Column({ name: 'payment_method_name', type: 'varchar', length: 50 }) paymentMethodName: string;
  @Column({ name: 'receiver_holder_name', type: 'varchar', length: 150 }) receiverHolderName: string;
  @Column({ name: 'receiver_account_number', type: 'varchar', length: 100 }) receiverAccountNumber: string;
  @Column({ name: 'receiver_account_type', type: 'varchar', length: 50 }) receiverAccountType: string;
  @Column({ name: 'receiver_bank_name', type: 'varchar', length: 150, nullable: true }) receiverBankName: string | null;
  @Column({ name: 'receiver_branch_name', type: 'varchar', length: 150, nullable: true }) receiverBranchName: string | null;
  @Column({ name: 'receiver_instructions', type: 'text' }) receiverInstructions: string;
  @Column({ name: 'receiver_qr_code_url', type: 'varchar', length: 500, nullable: true }) receiverQrCodeUrl: string | null;
  @Column({ name: 'sender_account_number', type: 'varchar', length: 100 }) senderAccountNumber: string;
  @Column({ name: 'transaction_id', type: 'varchar', length: 120, unique: true }) transactionId: string;
  @Column({ name: 'payment_date', type: 'timestamptz' }) paymentDate: Date;
  @Column({ name: 'proof_image_url', type: 'varchar', length: 500 }) proofImageUrl: string;
  @Column({ type: 'text', nullable: true }) notes: string | null;
  @Column({ type: 'varchar', length: 20, default: SecurityDepositStatus.PENDING }) status: SecurityDepositStatus;
  @Column({ name: 'reviewed_by', type: 'integer', nullable: true }) reviewedBy: number | null;
  @Column({ name: 'reviewed_at', type: 'timestamptz', nullable: true }) reviewedAt: Date | null;
  @Column({ name: 'rejection_reason', type: 'text', nullable: true }) rejectionReason: string | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
}
