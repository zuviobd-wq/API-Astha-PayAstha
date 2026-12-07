import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { Role } from '../../roles/entities/role.entity.js';
import { Permission } from './permission.entity.js';

@Entity('role_permissions')
@Unique('UQ_ROLE_PERMISSIONS_ROLE_PERMISSION', ['roleId', 'permissionId'])
@Index('IDX_ROLE_PERMISSIONS_ROLE_ID', ['roleId'])
@Index('IDX_ROLE_PERMISSIONS_PERMISSION_ID', ['permissionId'])
export class RolePermission {
  @PrimaryGeneratedColumn('increment')
  id: number;

  @Column({ name: 'role_id', type: 'integer' })
  roleId: number;

  @Column({ name: 'permission_id', type: 'integer' })
  permissionId: number;

  @Column({ name: 'granted_by', type: 'integer', nullable: true })
  grantedById: number | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @ManyToOne(() => Role, (role) => role.rolePermissions, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'role_id' })
  role: Role;

  @ManyToOne(() => Permission, (permission) => permission.rolePermissions, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'permission_id' })
  permission: Permission;
}
