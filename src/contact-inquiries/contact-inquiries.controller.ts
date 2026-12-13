import { Body, Controller, Get, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Public } from '../common/decorators/public.decorator.js';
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
import { CreateContactInquiryDto } from './dto/create-contact-inquiry.dto.js';
import { UpdateContactPageDto } from './dto/update-contact-page.dto.js';
import { ContactInquiriesService } from './contact-inquiries.service.js';

@ApiTags('Contact Inquiries & Page CMS')
@ApiCookieAuth('cookie')
@Controller('api/v1')
@UseGuards(RolesGuard, PermissionsGuard)
export class ContactInquiriesController {
  constructor(private readonly service: ContactInquiriesService) {}

  @Post('contact-inquiries')
  @Public()
  @ApiOperation({ summary: 'Submit a public contact inquiry' })
  async create(@Body() dto: CreateContactInquiryDto) {
    const data = await this.service.create(dto);
    return {
      success: true,
      message: 'Your inquiry was received',
      data: { id: data.id, createdAt: data.createdAt },
    };
  }

  @Get('contact-inquiries')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('dashboard.view')
  @ApiOperation({ summary: 'List contact inquiries (ADMIN / permitted EMPLOYEE)' })
  async findAll(@Query('page') page?: string, @Query('limit') limit?: string) {
    const data = await this.service.findAll(Number(page) || 1, Number(limit) || 20);
    return {
      success: true,
      message: 'Contact inquiries retrieved successfully',
      data,
    };
  }

  @Get('contact-page')
  @Public()
  @ApiOperation({ summary: 'Get public Contact page content' })
  async getPublicContactPage() {
    const data = await this.service.getPublicContactPage();
    return {
      success: true,
      message: 'Contact page content retrieved',
      data,
    };
  }

  @Get('admin/contact-page')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('dashboard.view')
  @ApiOperation({ summary: 'Get Contact page content for admin editor' })
  async getAdminContactPage() {
    const data = await this.service.getAdminContactPage();
    return {
      success: true,
      message: 'Admin contact page content retrieved',
      data,
    };
  }

  @Put('admin/contact-page')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('dashboard.view')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Update public Contact page content' })
  async updateAdminContactPage(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: UpdateContactPageDto,
    @Req() req: Request,
  ) {
    const data = await this.service.updateAdminContactPage(actor, dto, {
      ipAddress: extractClientIp(req),
      userAgent: extractUserAgent(req),
    });
    return {
      success: true,
      message: 'Contact page updated successfully',
      data,
    };
  }
}
