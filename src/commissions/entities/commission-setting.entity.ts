import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from '../../users/entities/user.entity.js';

@Entity('commission_settings')
@Index('IDX_COMMISSION_SETTINGS_AGENT_EFFECTIVE', ['agentId', 'effectiveFrom'])
export class CommissionSetting {
  @PrimaryGeneratedColumn('increment')
  id: number;

  @Column({ name: 'agent_id', type: 'integer' })
  agentId: number;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'agent_id' })
  agent: User;

  @Column({
    name: 'daily_commission_rate',
    type: 'numeric',
    precision: 5,
    scale: 2,
  })
  dailyCommissionRate: string;

  @Column({ name: 'effective_from', type: 'date' })
  effectiveFrom: string;

  @Column({ name: 'set_by', type: 'integer', nullable: true })
  setById: number | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'set_by' })
  setBy: User | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
