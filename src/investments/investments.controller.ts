import {
  Body,
  Controller,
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
  ApiQuery,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { RequirePermissions } from '../common/decorators/permissions.decorator.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { InvestmentStatus } from '../common/enums/investment.enum.js';
import { RoleName } from '../common/enums/role-name.enum.js';
import { PermissionsGuard } from '../common/guards/permissions.guard.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface.js';
import {
  extractClientIp,
  extractUserAgent,
} from '../common/utils/request-metadata.util.js';
import {
  CreateInvestmentDto,
  RejectInvestmentDto,
} from './dto/investment.dto.js';
import { InvestmentsService } from './investments.service.js';

@ApiTags('Investments')
@ApiBearerAuth('bearer')
@ApiCookieAuth('cookie')
@Controller('api/v1')
@UseGuards(RolesGuard, PermissionsGuard)
export class InvestmentsController {
  constructor(private readonly investmentsService: InvestmentsService) {}

  @Post('investments')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Submit a manual payment investment request' })
  @Roles(RoleName.AGENT, RoleName.STAR)
  @RequirePermissions('investments.create')
  async create(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: CreateInvestmentDto,
    @Req() req: Request,
  ) {
    const data = await this.investmentsService.create(actor, dto, {
      ipAddress: extractClientIp(req),
      userAgent: extractUserAgent(req),
    });
    return {
      success: true,
      message: 'Investment request submitted successfully',
      data,
    };
  }

  @Get('investments/my')
  @ApiOperation({ summary: 'List authenticated agent investments' })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'status', required: false, enum: InvestmentStatus })
  @Roles(RoleName.AGENT, RoleName.STAR)
  @RequirePermissions('investments.view')
  async myInvestments(
    @CurrentUser() actor: AuthenticatedUser,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('status') status?: InvestmentStatus,
  ) {
    const data = await this.investmentsService.findMyInvestments(actor.id, {
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 20,
      status,
    });
    return {
      success: true,
      message: 'My investments retrieved successfully',
      data,
    };
  }

  @Patch('investments/:id/cancel')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Cancel own pending investment request' })
  @Roles(RoleName.AGENT, RoleName.STAR)
  @RequirePermissions('investments.create')
  async cancel(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
  ) {
    const data = await this.investmentsService.cancelByAgent(actor, id, {
      ipAddress: extractClientIp(req),
      userAgent: extractUserAgent(req),
    });
    return {
      success: true,
      message: 'Investment request cancelled',
      data,
    };
  }

  @Get('admin/investments')
  @ApiOperation({ summary: 'List all investment requests (ADMIN only)' })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'status', required: false, enum: InvestmentStatus })
  @ApiQuery({ name: 'search', required: false, type: String })
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('investments.view')
  async listAdmin(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('status') status?: InvestmentStatus,
    @Query('search') search?: string,
  ) {
    const data = await this.investmentsService.findAllAdmin({
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 20,
      status,
      search,
    });
    return {
      success: true,
      message: 'Admin investments retrieved successfully',
      data,
    };
  }

  @Patch('admin/investments/:id/approve')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Approve investment request (ADMIN only)' })
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('investments.approve')
  async approve(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
  ) {
    const data = await this.investmentsService.approve(actor, id, {
      ipAddress: extractClientIp(req),
      userAgent: extractUserAgent(req),
    });
    return {
      success: true,
      message: 'Investment approved successfully',
      data,
    };
  }

  @Patch('admin/investments/:id/reject')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Reject investment request (ADMIN only)' })
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('investments.approve')
  async reject(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: RejectInvestmentDto,
    @Req() req: Request,
  ) {
    const data = await this.investmentsService.reject(
      actor,
      id,
      dto.rejectionReason,
      {
        ipAddress: extractClientIp(req),
        userAgent: extractUserAgent(req),
      },
    );
    return {
      success: true,
      message: 'Investment rejected successfully',
      data,
    };
  }
}
