import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLogsModule } from '../audit-logs/audit-logs.module.js';
import { Permission } from '../permissions/entities/permission.entity.js';
import { PermissionsModule } from '../permissions/permissions.module.js';
import { Role } from '../roles/entities/role.entity.js';
import { SessionsModule } from '../sessions/sessions.module.js';
import { User } from './entities/user.entity.js';
import { UsersController } from './users.controller.js';
import { UsersService } from './users.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([User, Role, Permission]),
    PermissionsModule,
    SessionsModule,
    AuditLogsModule,
  ],
  controllers: [UsersController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
