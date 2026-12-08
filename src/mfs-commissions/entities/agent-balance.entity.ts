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

@Entity('agent_balances')
export class AgentBalance {
  @PrimaryColumn({ name: 'agent_id', type: 'integer' })
  agentId: number;

  @OneToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'agent_id' })
  agent: User;

  @Column({ type: 'numeric', precision: 14, scale: 2, default: '0.00' })
  balance: string;

  @Column({ name: 'reserved_balance', type: 'numeric', precision: 14, scale: 2, default: '0.00' })
  reservedBalance: string;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
