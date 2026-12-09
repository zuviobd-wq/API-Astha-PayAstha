import { CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique, UpdateDateColumn, Column } from 'typeorm';
import { User } from '../../users/entities/user.entity.js';
import { AuditLog } from './audit-log.entity.js';

@Entity('admin_activity_reads')
@Unique('UQ_ADMIN_ACTIVITY_READ_ADMIN_LOG', ['adminId', 'auditLogId'])
@Index('IDX_ADMIN_ACTIVITY_READ_ADMIN', ['adminId'])
export class AdminActivityRead {
  @PrimaryGeneratedColumn('increment')
  id: number;

  @Column({ name: 'admin_id', type: 'integer' })
  adminId: number;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'admin_id' })
  admin: User;

  @Column({ name: 'audit_log_id', type: 'integer' })
  auditLogId: number;

  @ManyToOne(() => AuditLog, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'audit_log_id' })
  auditLog: AuditLog;

  @CreateDateColumn({ name: 'read_at', type: 'timestamptz' })
  readAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
