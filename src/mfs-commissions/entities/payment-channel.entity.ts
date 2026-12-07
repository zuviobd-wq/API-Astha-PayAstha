import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { MfsChannelCode } from '../../common/enums/investment.enum.js';

@Entity('payment_channels')
export class PaymentChannel {
  @PrimaryGeneratedColumn('increment')
  id: number;

  @Column({ type: 'varchar', length: 30, unique: true })
  code: MfsChannelCode;

  @Column({ type: 'varchar', length: 120 })
  name: string;

  @Column({ type: 'varchar', length: 60 })
  provider: string;

  @Column({
    name: 'merchant_account_number',
    type: 'varchar',
    length: 80,
    nullable: true,
  })
  merchantAccountNumber: string | null;

  @Column({
    name: 'verification_mode',
    type: 'varchar',
    length: 40,
    default: 'RECONCILIATION',
  })
  verificationMode: string;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
