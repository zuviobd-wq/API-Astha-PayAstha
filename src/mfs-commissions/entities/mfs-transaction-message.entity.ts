import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { MfsTransaction } from './mfs-transaction.entity.js';
import { User } from '../../users/entities/user.entity.js';

@Entity('mfs_transaction_messages')
@Index('IDX_MFS_TX_MESSAGES_TRANSACTION_CREATED', [
  'transactionId',
  'createdAt',
])
export class MfsTransactionMessage {
  @PrimaryGeneratedColumn('increment')
  id: number;

  @Column({ name: 'transaction_id', type: 'integer' })
  transactionId: number;

  @ManyToOne(() => MfsTransaction, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'transaction_id' })
  transaction: MfsTransaction;

  @Column({ name: 'sender_id', type: 'integer', nullable: true })
  senderId: number | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'sender_id' })
  sender: User | null;

  @Column({ name: 'sender_name', type: 'varchar', length: 150 })
  senderName: string;

  @Column({ name: 'sender_role', type: 'varchar', length: 20 })
  senderRole: string;

  @Column({ type: 'text', nullable: true })
  content: string | null;

  @Column({
    name: 'attachment_data',
    type: 'bytea',
    nullable: true,
    select: false,
  })
  attachmentData: Buffer | null;

  @Column({
    name: 'attachment_mime_type',
    type: 'varchar',
    length: 50,
    nullable: true,
  })
  attachmentMimeType: string | null;

  @Column({
    name: 'attachment_file_name',
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  attachmentFileName: string | null;

  @Column({ name: 'read_at', type: 'timestamptz', nullable: true })
  readAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
