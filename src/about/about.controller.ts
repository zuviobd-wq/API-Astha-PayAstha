import { Body, Controller, Get, Post, Put, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { RequirePermissions } from '../common/decorators/permissions.decorator.js';
import { Public } from '../common/decorators/public.decorator.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { RoleName } from '../common/enums/role-name.enum.js';
import { PermissionsGuard } from '../common/guards/permissions.guard.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface.js';
import {
  extractClientIp,
  extractUserAgent,
} from '../common/utils/request-metadata.util.js';
import { UpdateAboutPageDto } from './dto/update-about-page.dto.js';
import { AboutService } from './about.service.js';

@ApiTags('About Page')
@Controller('api/v1')
@UseGuards(RolesGuard, PermissionsGuard)
export class AboutController {
  constructor(private readonly aboutService: AboutService) {}

  @Get('about')
  @Public()
  @ApiOperation({ summary: 'Get public About page content' })
  async getPublicAbout() {
    const data = await this.aboutService.getPublicAbout();
    return {
      success: true,
      message: 'About page content retrieved',
      data,
    };
  }

  @Get('admin/about')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('dashboard.view')
  @ApiOperation({ summary: 'Get About page content for admin editor' })
  async getAdminAbout() {
    const data = await this.aboutService.getAdminAbout();
    return {
      success: true,
      message: 'Admin about page content retrieved',
      data,
    };
  }

  @Put('admin/about')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('settings.update')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Update public About page content' })
  async updateAdminAbout(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: UpdateAboutPageDto,
    @Req() req: Request,
  ) {
    const data = await this.aboutService.updateAdminAbout(actor, dto, {
      ipAddress: extractClientIp(req),
      userAgent: extractUserAgent(req),
    });
    return {
      success: true,
      message: 'About page updated successfully',
      data,
    };
  }

  @Post('admin/about/reset')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('settings.update')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Reset public About page content to defaults' })
  async resetAdminAbout(
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ) {
    const data = await this.aboutService.resetAdminAbout(actor, {
      ipAddress: extractClientIp(req),
      userAgent: extractUserAgent(req),
    });
    return {
      success: true,
      message: 'About page reset to default content',
      data,
    };
  }
}
