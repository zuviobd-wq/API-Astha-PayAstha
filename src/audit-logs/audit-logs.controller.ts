import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCookieAuth,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { RequirePermissions } from '../common/decorators/permissions.decorator.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { RoleName } from '../common/enums/role-name.enum.js';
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

  @Get()
  @ApiOperation({ summary: 'List audit logs (ADMIN only)' })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'module', required: false, type: String })
  @ApiQuery({ name: 'action', required: false, type: String })
  @ApiQuery({ name: 'actorUserId', required: false, type: Number })
  @ApiQuery({ name: 'targetUserId', required: false, type: Number })
  @Roles(RoleName.ADMIN)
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
