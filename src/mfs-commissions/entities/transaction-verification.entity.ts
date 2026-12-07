import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { MfsVerificationStatus } from '../../common/enums/investment.enum.js';
import { User } from '../../users/entities/user.entity.js';
import { MfsTransaction } from './mfs-transaction.entity.js';

@Entity('transaction_verifications')
@Index('IDX_TX_VERIFICATION_TX_ID', ['mfsTransactionId'])
export class TransactionVerification {
  @PrimaryGeneratedColumn('increment')
  id: number;

  @Column({ name: 'mfs_transaction_id', type: 'integer' })
  mfsTransactionId: number;

  @ManyToOne(() => MfsTransaction, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'mfs_transaction_id' })
  mfsTransaction: MfsTransaction;

  @Column({ name: 'verification_method', type: 'varchar', length: 40 })
  verificationMethod: string;

  @Column({ name: 'provider_reference', type: 'varchar', length: 150 })
  providerReference: string;

  @Column({ name: 'verification_status', type: 'varchar', length: 30 })
  verificationStatus: MfsVerificationStatus;

  @Column({ type: 'jsonb', nullable: true })
  payload: Record<string, unknown> | null;

  @Column({ name: 'verified_by', type: 'integer', nullable: true })
  verifiedById: number | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'verified_by' })
  verifiedBy: User | null;

  @Column({ type: 'text', nullable: true })
  remarks: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
