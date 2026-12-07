import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { PermissionAction } from '../../common/enums/permission-action.enum.js';

@Entity('permissions')
@Index('IDX_PERMISSIONS_MODULE_ACTION', ['module', 'action'])
export class Permission {
  @PrimaryGeneratedColumn('increment')
  id: number;

  @Column({ type: 'varchar', length: 150 })
  name: string;

  @Column({ name: 'permission_key', type: 'varchar', length: 150, unique: true })
  permissionKey: string;

  @Column({ type: 'varchar', length: 100 })
  module: string;

  @Column({ name: 'page_name', type: 'varchar', length: 100 })
  pageName: string;

  @Column({
    type: 'varchar',
    length: 30,
  })
  action: PermissionAction;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @OneToMany('RolePermission', 'permission')
  rolePermissions: unknown[];

  @OneToMany('UserPermission', 'permission')
  userPermissions: unknown[];
}
