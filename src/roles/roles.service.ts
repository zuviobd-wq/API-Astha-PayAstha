import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { RolePermission } from '../permissions/entities/role-permission.entity.js';
import { Role } from './entities/role.entity.js';

@Injectable()
export class RolesService {
  constructor(
    @InjectRepository(Role)
    private readonly roleRepo: Repository<Role>,
    @InjectRepository(RolePermission)
    private readonly rolePermissionRepo: Repository<RolePermission>,
  ) {}

  async findAll(): Promise<Role[]> {
    return this.roleRepo.find({ order: { name: 'ASC' } });
  }

  async findById(id: number): Promise<Role> {
    const role = await this.roleRepo.findOne({ where: { id } });
    if (!role) {
      throw new NotFoundException('Role not found');
    }
    return role;
  }

  async findByName(name: string): Promise<Role> {
    const role = await this.roleRepo.findOne({ where: { name } });
    if (!role) {
      throw new NotFoundException(`Role "${name}" not found`);
    }
    return role;
  }

  async getRolePermissions(roleId: number) {
    const role = await this.findById(roleId);
    const rolePermissions = await this.rolePermissionRepo.find({
      where: { roleId },
      relations: ['permission'],
    });
    return {
      role: {
        id: role.id,
        name: role.name,
        description: role.description,
        isSystemRole: role.isSystemRole,
      },
      permissions: rolePermissions.map((rp) => ({
        id: rp.permission.id,
        name: rp.permission.name,
        permissionKey: rp.permission.permissionKey,
        module: rp.permission.module,
        pageName: rp.permission.pageName,
        action: rp.permission.action,
      })),
    };
  }
}
