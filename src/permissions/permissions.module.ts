import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLogsModule } from '../audit-logs/audit-logs.module.js';
import { Role } from '../roles/entities/role.entity.js';
import { RolesService } from '../roles/roles.service.js';
import { User } from '../users/entities/user.entity.js';
import { Permission } from './entities/permission.entity.js';
import { RolePermission } from './entities/role-permission.entity.js';
import { UserPermission } from './entities/user-permission.entity.js';
import { PermissionsController } from './permissions.controller.js';
import { PermissionsService } from './permissions.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Permission,
      RolePermission,
      UserPermission,
      Role,
      User,
    ]),
    AuditLogsModule,
  ],
  controllers: [PermissionsController],
  providers: [PermissionsService, RolesService],
  exports: [PermissionsService, RolesService],
})
export class PermissionsModule {}
