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
import { User } from '../users/entities/user.entity.js';

export type AgentPaymentMethodType = 'MOBILE_BANKING' | 'BANK';
export type AgentAccountOwnership = 'PERSONAL' | 'AGENT';

@Entity('agent_payment_accounts')
@Index('IDX_AGENT_PAYMENT_ACCOUNTS_AGENT', ['agentId'])
export class AgentPaymentAccount {
  @PrimaryGeneratedColumn('increment')
  id: number;

  @Column({ name: 'agent_id', type: 'integer' })
  agentId: number;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'agent_id' })
  agent: User;

  @Column({ name: 'method_type', type: 'varchar', length: 30 })
  methodType: AgentPaymentMethodType;

  @Column({ name: 'provider_name', type: 'varchar', length: 100, nullable: true })
  providerName: string | null;

  @Column({ name: 'account_holder_name', type: 'varchar', length: 150 })
  accountHolderName: string;

  @Column({ name: 'account_number', type: 'varchar', length: 100 })
  accountNumber: string;

  @Column({ name: 'account_ownership', type: 'varchar', length: 20 })
  accountOwnership: AgentAccountOwnership;

  @Column({ name: 'bank_name', type: 'varchar', length: 150, nullable: true })
  bankName: string | null;

  @Column({ name: 'bank_account_type', type: 'varchar', length: 50, nullable: true })
  bankAccountType: string | null;

  @Column({ name: 'branch_name', type: 'varchar', length: 150, nullable: true })
  branchName: string | null;

  @Column({ name: 'routing_number', type: 'varchar', length: 50, nullable: true })
  routingNumber: string | null;

  @Column({ name: 'swift_code', type: 'varchar', length: 20, nullable: true })
  swiftCode: string | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt: Date | null;
}
