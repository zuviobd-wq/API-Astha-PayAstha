import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCookieAuth,
  ApiOperation,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { RequirePermissions } from '../common/decorators/permissions.decorator.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { RoleName } from '../common/enums/role-name.enum.js';
import { PermissionsGuard } from '../common/guards/permissions.guard.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface.js';
import {
  extractClientIp,
  extractUserAgent,
} from '../common/utils/request-metadata.util.js';
import { RolesService } from '../roles/roles.service.js';
import {
  AssignRolePermissionsDto,
  AssignUserPermissionsDto,
} from './dto/assign-permissions.dto.js';
import { PermissionsService } from './permissions.service.js';

@ApiTags('Roles & Permissions')
@ApiBearerAuth('bearer')
@ApiCookieAuth('cookie')
@Controller('api/v1')
@UseGuards(RolesGuard, PermissionsGuard)
export class PermissionsController {
  constructor(
    private readonly permissionsService: PermissionsService,
    private readonly rolesService: RolesService,
  ) { }

  @Get('permissions')
  @ApiOperation({ summary: 'List all available system permissions' })
  @RequirePermissions('permissions.view')
  async listPermissions() {
    const permissions = await this.permissionsService.listAll();
    return {
      success: true,
      message: 'Permissions retrieved successfully',
      data: permissions,
    };
  }

  @Get('permissions/pages')
  @ApiOperation({
    summary:
      'List dashboard pages grouped with their required backend permissions',
  })
  @RequirePermissions('permissions.view')
  async listPageAccessCatalog() {
    const pages = await this.permissionsService.listPageAccessCatalog();
    return {
      success: true,
      message: 'Page access catalog retrieved successfully',
      data: pages,
    };
  }

  @Get('roles')
  @ApiOperation({ summary: 'List all system roles (ADMIN only)' })
  @Roles(RoleName.ADMIN)
  async listRoles() {
    const roles = await this.rolesService.findAll();
    return {
      success: true,
      message: 'Roles retrieved successfully',
      data: roles,
    };
  }

  @Get('roles/:id/permissions')
  @ApiOperation({ summary: 'Get permissions assigned to a role (ADMIN only)' })
  @Roles(RoleName.ADMIN)
  @RequirePermissions('roles.manage')
  async getRolePermissions(@Param('id', ParseIntPipe) id: number) {
    const data = await this.rolesService.getRolePermissions(id);
    return {
      success: true,
      message: 'Role permissions retrieved successfully',
      data,
    };
  }

  @Put('roles/:id/permissions')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Assign permissions to a role (ADMIN only)' })
  @Roles(RoleName.ADMIN)
  @RequirePermissions('roles.manage')
  async updateRolePermissions(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: AssignRolePermissionsDto,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    const data = await this.permissionsService.assignRolePermissions(
      actor,
      id,
      dto.permissionKeys,
      {
        ipAddress: extractClientIp(req),
        userAgent: extractUserAgent(req),
      },
    );
    return {
      success: true,
      message: 'Role permissions updated successfully',
      data,
    };
  }

  @Get('users/:id/permissions')
  @ApiOperation({ summary: 'Get effective permissions and overrides for a user' })
  @RequirePermissions('employees.view')
  async getUserPermissions(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    const data = await this.permissionsService.getUserPermissionsDetails(id, actor);
    return {
      success: true,
      message: 'User permissions retrieved successfully',
      data,
    };
  }

  @Put('users/:id/permissions')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Assign or override permissions for a user' })
  @RequirePermissions('employees.permissions.assign')
  async updateUserPermissions(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: AssignUserPermissionsDto,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    const data = await this.permissionsService.assignUserPermissions(
      actor,
      id,
      dto.permissions,
      {
        ipAddress: extractClientIp(req),
        userAgent: extractUserAgent(req),
      },
    );
    return {
      success: true,
      message: 'User permissions updated successfully',
      data,
    };
  }
}
