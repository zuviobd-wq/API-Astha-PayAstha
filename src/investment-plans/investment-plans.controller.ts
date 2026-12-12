import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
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
import { Public } from '../common/decorators/public.decorator.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { RoleName } from '../common/enums/role-name.enum.js';
import { PlanStatus } from '../common/enums/investment.enum.js';
import { PermissionsGuard } from '../common/guards/permissions.guard.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface.js';
import {
  extractClientIp,
  extractUserAgent,
} from '../common/utils/request-metadata.util.js';
import {
  CreateInvestmentPlanDto,
  UpdateInvestmentPlanDto,
  UpdatePlanStatusDto,
} from './dto/investment-plan.dto.js';
import { InvestmentPlansService } from './investment-plans.service.js';

@ApiTags('Categories')
@Controller('api/v1')
@UseGuards(RolesGuard, PermissionsGuard)
export class InvestmentPlansController {
  constructor(private readonly investmentPlansService: InvestmentPlansService) {}

  @Public()
  @Get('categories')
  @ApiOperation({ summary: 'List published service categories' })
  async listPublic(@Query('homepage') homepage?: string) {
    const data = await this.investmentPlansService.findAllPublic(homepage === 'true');
    return { success: true, message: 'Published categories retrieved successfully', data };
  }

  @Public()
  @Get('categories/:slug')
  @ApiOperation({ summary: 'Get published category details by slug' })
  async getPublic(@Param('slug') slug: string) {
    const data = await this.investmentPlansService.findOnePublic(slug);
    return { success: true, message: 'Category retrieved successfully', data };
  }

  @Get('admin/categories')
  @ApiBearerAuth('bearer')
  @ApiCookieAuth('cookie')
  @ApiOperation({ summary: 'List categories with filters and pagination (ADMIN only)' })
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('categories.view')
  async listAdmin(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('status') status?: PlanStatus,
    @Query('homepageVisible') homepageVisible?: string,
    @Query('sortBy') sortBy?: 'name' | 'displayOrder' | 'createdAt' | 'cashInRate' | 'cashOutRate',
    @Query('sortOrder') sortOrder?: 'ASC' | 'DESC',
  ) {
    const data = await this.investmentPlansService.findAllAdmin({
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
      search,
      status,
      homepageVisible: homepageVisible === undefined ? undefined : homepageVisible === 'true',
      sortBy,
      sortOrder,
    });
    return { success: true, message: 'Categories retrieved successfully', data };
  }

  @Get('admin/categories/:id')
  @ApiBearerAuth('bearer')
  @ApiCookieAuth('cookie')
  @ApiOperation({ summary: 'Get category details for administration (ADMIN only)' })
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('categories.view')
  async getAdmin(@Param('id', ParseIntPipe) id: number) {
    const data = await this.investmentPlansService.findOneAdmin(id);
    return { success: true, message: 'Category details retrieved successfully', data };
  }

  @Post('admin/categories')
  @ApiBearerAuth('bearer')
  @ApiCookieAuth('cookie')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Create category (ADMIN only)' })
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('categories.create')
  async create(@CurrentUser() actor: AuthenticatedUser, @Body() dto: CreateInvestmentPlanDto, @Req() req: Request) {
    const data = await this.investmentPlansService.create(actor, dto, {
      ipAddress: extractClientIp(req), userAgent: extractUserAgent(req),
    });
    return { success: true, message: 'Category created successfully', data };
  }

  @Patch('admin/categories/:id')
  @ApiBearerAuth('bearer')
  @ApiCookieAuth('cookie')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Update category (ADMIN only)' })
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('categories.update')
  async update(@CurrentUser() actor: AuthenticatedUser, @Param('id', ParseIntPipe) id: number, @Body() dto: UpdateInvestmentPlanDto, @Req() req: Request) {
    const data = await this.investmentPlansService.update(actor, id, dto, {
      ipAddress: extractClientIp(req), userAgent: extractUserAgent(req),
    });
    return { success: true, message: 'Category updated successfully', data };
  }

  @Patch('admin/categories/:id/status')
  @ApiBearerAuth('bearer')
  @ApiCookieAuth('cookie')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Publish or unpublish category (ADMIN only)' })
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('categories.update')
  async updateStatus(@CurrentUser() actor: AuthenticatedUser, @Param('id', ParseIntPipe) id: number, @Body() dto: UpdatePlanStatusDto, @Req() req: Request) {
    const data = await this.investmentPlansService.updateStatus(actor, id, dto.status, {
      ipAddress: extractClientIp(req), userAgent: extractUserAgent(req),
    });
    return { success: true, message: 'Category publication status updated', data };
  }

  @Delete('admin/categories/:id')
  @ApiBearerAuth('bearer')
  @ApiCookieAuth('cookie')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Archive category (ADMIN only)' })
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('categories.delete')
  async remove(@CurrentUser() actor: AuthenticatedUser, @Param('id', ParseIntPipe) id: number, @Req() req: Request) {
    const data = await this.investmentPlansService.remove(actor, id, {
      ipAddress: extractClientIp(req), userAgent: extractUserAgent(req),
    });
    return { success: true, message: 'Category archived successfully', data };
  }
}
