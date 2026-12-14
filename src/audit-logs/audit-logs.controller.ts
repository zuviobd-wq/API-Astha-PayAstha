import { Controller, Get, Param, ParseIntPipe, Patch, Query, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCookieAuth,
  ApiOperation,
  ApiQuery,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import { RequirePermissions } from '../common/decorators/permissions.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { RoleName } from '../common/enums/role-name.enum.js';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface.js';
import { PermissionsGuard } from '../common/guards/permissions.guard.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import { AuditLogsService } from './audit-logs.service.js';

@ApiTags('Audit Logs')
@ApiBearerAuth('bearer')
@ApiCookieAuth('cookie')
@Controller('api/v1/audit-logs')
@UseGuards(RolesGuard, PermissionsGuard)
export class AuditLogsController {
  constructor(private readonly auditLogsService: AuditLogsService) {}

  @Get('agent-activity')
  @ApiOperation({ summary: 'List agent activity notifications for ADMIN' })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('audit_logs.view')
  async listAgentActivity(
    @CurrentUser() admin: AuthenticatedUser,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const data = await this.auditLogsService.findAgentActivity(admin.id, {
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 20,
    });
    return { success: true, message: 'Agent activity notifications loaded', data };
  }

  @Patch('agent-activity/read-all')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Mark all agent activity notifications as read' })
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('audit_logs.view')
  async markAllAgentActivityRead(@CurrentUser() admin: AuthenticatedUser) {
    const data = await this.auditLogsService.markAllAgentActivityRead(admin);
    return { success: true, message: 'All agent activity notifications marked read', data };
  }

  @Patch('agent-activity/:id/read')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Mark an agent activity notification as read' })
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('audit_logs.view')
  async markAgentActivityRead(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
  ) {
    const data = await this.auditLogsService.markAgentActivityRead(admin, id);
    return { success: true, message: 'Agent activity notification marked read', data };
  }

  @Get()
  @ApiOperation({ summary: 'List audit logs (ADMIN only)' })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'module', required: false, type: String })
  @ApiQuery({ name: 'action', required: false, type: String })
  @ApiQuery({ name: 'actorUserId', required: false, type: Number })
  @ApiQuery({ name: 'targetUserId', required: false, type: Number })
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('audit_logs.view')
  async listAuditLogs(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('module') module?: string,
    @Query('action') action?: string,
    @Query('actorUserId') actorUserId?: string,
    @Query('targetUserId') targetUserId?: string,
  ) {
    const data = await this.auditLogsService.findAll({
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 20,
      module,
      action,
      actorUserId: actorUserId ? Number(actorUserId) : undefined,
      targetUserId: targetUserId ? Number(targetUserId) : undefined,
    });
    return {
      success: true,
      message: 'Audit logs retrieved successfully',
      data,
    };
  }
}
