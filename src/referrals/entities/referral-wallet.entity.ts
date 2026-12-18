import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  OneToOne,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { User } from '../../users/entities/user.entity.js';

@Entity('referral_wallets')
export class ReferralWallet {
  @PrimaryColumn({ name: 'agent_id', type: 'integer' })
  agentId: number;

  @OneToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'agent_id' })
  agent: User;

  @Column({
    name: 'available_balance',
    type: 'numeric',
    precision: 14,
    scale: 2,
    default: '0.00',
  })
  availableBalance: string;

  @Column({
    name: 'reserved_balance',
    type: 'numeric',
    precision: 14,
    scale: 2,
    default: '0.00',
  })
  reservedBalance: string;

  @Column({
    name: 'total_earned',
    type: 'numeric',
    precision: 14,
    scale: 2,
    default: '0.00',
  })
  totalEarned: string;

  @Column({
    name: 'total_withdrawn',
    type: 'numeric',
    precision: 14,
    scale: 2,
    default: '0.00',
  })
  totalWithdrawn: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
