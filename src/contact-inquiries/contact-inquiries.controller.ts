import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../common/decorators/public.decorator.js';
import { RequirePermissions } from '../common/decorators/permissions.decorator.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { RoleName } from '../common/enums/role-name.enum.js';
import { PermissionsGuard } from '../common/guards/permissions.guard.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import { CreateContactInquiryDto } from './dto/create-contact-inquiry.dto.js';
import { ContactInquiriesService } from './contact-inquiries.service.js';

@ApiTags('Contact Inquiries')
@ApiCookieAuth('cookie')
@Controller('api/v1/contact-inquiries')
@UseGuards(RolesGuard, PermissionsGuard)
export class ContactInquiriesController {
  constructor(private readonly service: ContactInquiriesService) {}

  @Post()
  @Public()
  @ApiOperation({ summary: 'Submit a public contact inquiry' })
  async create(@Body() dto: CreateContactInquiryDto) {
    const data = await this.service.create(dto);
    return { success: true, message: 'Your inquiry was received', data: { id: data.id, createdAt: data.createdAt } };
  }

  @Get()
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('dashboard.view')
  @ApiOperation({ summary: 'List contact inquiries (ADMIN only)' })
  async findAll(@Query('page') page?: string, @Query('limit') limit?: string) {
    const data = await this.service.findAll(Number(page) || 1, Number(limit) || 20);
    return { success: true, message: 'Contact inquiries retrieved successfully', data };
  }
}
