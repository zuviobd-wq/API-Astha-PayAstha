import { Controller, Get, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCookieAuth,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { RequirePermissions } from '../common/decorators/permissions.decorator.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { RoleName } from '../common/enums/role-name.enum.js';
import { PermissionsGuard } from '../common/guards/permissions.guard.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface.js';
import { DashboardService } from './dashboard.service.js';

@ApiTags('Dashboard')
@ApiBearerAuth('bearer')
@ApiCookieAuth('cookie')
@Controller('api/v1/dashboard')
@UseGuards(PermissionsGuard)
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get('overview')
  @ApiOperation({ summary: 'Get authenticated dashboard overview' })
  @RequirePermissions('dashboard.view')
  getOverview(@CurrentUser() user: AuthenticatedUser) {
    return {
      success: true,
      message: 'Dashboard overview retrieved successfully',
      data: {
        userId: user.id,
        fullName: user.fullName,
        email: user.email,
        role: user.roleName,
        allowedPermissions: user.permissions,
      },
    };
  }

  @Get('admin-overview')
  @UseGuards(RolesGuard, PermissionsGuard)
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('dashboard.view')
  @ApiOperation({ summary: 'Get aggregated admin overview across platform modules' })
  async getAdminOverview() {
    const data = await this.dashboardService.getAdminOverview();
    return {
      success: true,
      message: 'Admin overview loaded successfully',
      data,
    };
  }

  @Get('agent-leaderboard')
  @UseGuards(RolesGuard)
  @Roles(RoleName.AGENT, RoleName.STAR, RoleName.ADMIN, RoleName.EMPLOYEE)
  @ApiOperation({ summary: 'Get top agent performance leaderboard for authenticated users' })
  async getAgentLeaderboard(@CurrentUser() user: AuthenticatedUser) {
    const data = await this.dashboardService.getAgentLeaderboard(user.id);
    return {
      success: true,
      message: 'Agent leaderboard loaded successfully',
      data,
    };
  }
}
