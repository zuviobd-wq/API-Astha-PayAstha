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
  CommissionModelType,
  WithdrawalStatus,
} from '../../common/enums/investment.enum.js';
import { User } from '../../users/entities/user.entity.js';

@Entity('withdrawals')
@Index('IDX_WITHDRAWALS_AGENT_STATUS', ['agentId', 'status'])
export class Withdrawal {
  @PrimaryGeneratedColumn('increment')
  id: number;

  @Column({ name: 'agent_id', type: 'integer' })
  agentId: number;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'agent_id' })
  agent: User;

  @Column({ type: 'numeric', precision: 14, scale: 2 })
  amount: string;

  @Column({
    name: 'commission_model',
    type: 'varchar',
    length: 20,
    default: CommissionModelType.FIXED,
  })
  commissionModel: CommissionModelType;

  @Column({ name: 'payment_method', type: 'varchar', length: 50 })
  paymentMethod: string;

  @Column({ name: 'account_details', type: 'text' })
  accountDetails: string;

  @Column({ name: 'idempotency_key', type: 'varchar', length: 150, nullable: true, unique: true })
  idempotencyKey: string | null;

  @Column({ name: 'request_date', type: 'timestamptz' })
  requestDate: Date;

  @Column({ name: 'processed_date', type: 'timestamptz', nullable: true })
  processedDate: Date | null;

  @Column({ name: 'admin_id', type: 'integer', nullable: true })
  adminId: number | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'admin_id' })
  admin: User | null;

  @Column({ type: 'varchar', length: 30, default: WithdrawalStatus.PENDING })
  status: WithdrawalStatus;

  @Column({ name: 'admin_remarks', type: 'text', nullable: true })
  adminRemarks: string | null;

  @Column({
    name: 'admin_screenshot_data',
    type: 'bytea',
    nullable: true,
    select: false,
  })
  adminScreenshotData: Buffer | null;

  @Column({
    name: 'admin_screenshot_mime_type',
    type: 'varchar',
    length: 50,
    nullable: true,
  })
  adminScreenshotMimeType: string | null;

  @Column({
    name: 'admin_screenshot_file_name',
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  adminScreenshotFileName: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
