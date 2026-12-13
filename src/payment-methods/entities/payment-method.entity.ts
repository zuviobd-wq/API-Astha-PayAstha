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
import {
  PaymentMethodType,
  PlanStatus,
} from '../../common/enums/investment.enum.js';
import { User } from '../../users/entities/user.entity.js';

@Entity('payment_methods')
@Index('IDX_PAYMENT_METHODS_STATUS', ['status'])
export class PaymentMethod {
  @PrimaryGeneratedColumn('increment')
  id: number;

  @Column({ name: 'method_name', type: 'varchar', length: 50 })
  methodName: PaymentMethodType | string;

  @Column({ name: 'account_holder_name', type: 'varchar', length: 150 })
  accountHolderName: string;

  @Column({ name: 'account_number', type: 'varchar', length: 100 })
  accountNumber: string;

  @Column({ name: 'account_type', type: 'varchar', length: 50 })
  accountType: string;

  @Column({ name: 'bank_name', type: 'varchar', length: 150, nullable: true })
  bankName: string | null;

  @Column({ name: 'branch_name', type: 'varchar', length: 150, nullable: true })
  branchName: string | null;

  @Column({ type: 'text' })
  instructions: string;

  @Column({ name: 'qr_code_url', type: 'varchar', length: 500, nullable: true })
  qrCodeUrl: string | null;

  @Column({ name: 'logo_image_url', type: 'varchar', length: 500, nullable: true })
  logoImageUrl: string | null;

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
