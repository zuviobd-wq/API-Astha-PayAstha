import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { CommissionStatus } from '../../common/enums/investment.enum.js';
import { Investment } from '../../investments/entities/investment.entity.js';
import { User } from '../../users/entities/user.entity.js';

@Entity('commissions')
@Unique('UQ_COMMISSIONS_INVESTMENT_DATE', ['investmentId', 'commissionDate'])
@Index('IDX_COMMISSIONS_AGENT_DATE', ['agentId', 'commissionDate'])
@Index('IDX_COMMISSIONS_STATUS', ['status'])
export class Commission {
  @PrimaryGeneratedColumn('increment')
  id: number;

  @Column({ name: 'agent_id', type: 'integer' })
  agentId: number;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'agent_id' })
  agent: User;

  @Column({ name: 'investment_id', type: 'integer' })
  investmentId: number;

  @ManyToOne(() => Investment, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'investment_id' })
  investment: Investment;

  @Column({ name: 'investment_amount', type: 'numeric', precision: 14, scale: 2 })
  investmentAmount: string;

  @Column({
    name: 'commission_percentage',
    type: 'numeric',
    precision: 5,
    scale: 2,
  })
  commissionPercentage: string;

  @Column({ name: 'commission_amount', type: 'numeric', precision: 14, scale: 2 })
  commissionAmount: string;

  @Column({ name: 'commission_date', type: 'date' })
  commissionDate: string;

  @Column({ type: 'varchar', length: 30, default: CommissionStatus.AVAILABLE })
  status: CommissionStatus;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
