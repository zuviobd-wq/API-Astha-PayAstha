import { Controller, Get, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCookieAuth,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { RequirePermissions } from '../common/decorators/permissions.decorator.js';
import { PermissionsGuard } from '../common/guards/permissions.guard.js';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface.js';

@ApiTags('Dashboard')
@ApiBearerAuth('bearer')
@ApiCookieAuth('cookie')
@Controller('api/v1/dashboard')
@UseGuards(PermissionsGuard)
export class DashboardController {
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
}
