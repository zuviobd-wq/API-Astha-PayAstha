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
import { Permission } from './permission.entity.js';

@Entity('user_permissions')
@Unique('UQ_USER_PERMISSIONS_USER_PERMISSION', ['userId', 'permissionId'])
@Index('IDX_USER_PERMISSIONS_USER_ID', ['userId'])
@Index('IDX_USER_PERMISSIONS_PERMISSION_ID', ['permissionId'])
export class UserPermission {
  @PrimaryGeneratedColumn('increment')
  id: number;

  @Column({ name: 'user_id', type: 'integer' })
  userId: number;

  @Column({ name: 'permission_id', type: 'integer' })
  permissionId: number;

  @Column({ type: 'boolean', default: true })
  granted: boolean;

  @Column({ name: 'granted_by', type: 'integer', nullable: true })
  grantedById: number | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @ManyToOne('User', { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: unknown;

  @ManyToOne(() => Permission, (permission) => permission.userPermissions, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'permission_id' })
  permission: Permission;

  @ManyToOne('User', { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'granted_by' })
  grantedBy: unknown;
}
