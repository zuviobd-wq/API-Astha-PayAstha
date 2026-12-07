import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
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

@ApiTags('Investment Plans')
@Controller('api/v1')
@UseGuards(RolesGuard, PermissionsGuard)
export class InvestmentPlansController {
  constructor(
    private readonly investmentPlansService: InvestmentPlansService,
  ) {}

  @Public()
  @Get('investment-plans')
  @ApiOperation({ summary: 'List active investment plans (Public)' })
  async listPublic() {
    const data = await this.investmentPlansService.findAllPublic();
    return {
      success: true,
      message: 'Active investment plans retrieved successfully',
      data,
    };
  }

  @Public()
  @Get('investment-plans/:id')
  @ApiOperation({ summary: 'Get active investment plan details (Public)' })
  async getPublic(@Param('id', ParseIntPipe) id: number) {
    const data = await this.investmentPlansService.findOnePublic(id);
    return {
      success: true,
      message: 'Investment plan retrieved successfully',
      data,
    };
  }

  @Get('admin/investment-plans')
  @ApiBearerAuth('bearer')
  @ApiCookieAuth('cookie')
  @ApiOperation({ summary: 'List all investment plans & stats (ADMIN only)' })
  @Roles(RoleName.ADMIN)
  @RequirePermissions('investment_plans.view')
  async listAdmin() {
    const data = await this.investmentPlansService.findAllAdmin();
    return {
      success: true,
      message: 'Admin investment plans retrieved successfully',
      data,
    };
  }

  @Post('admin/investment-plans')
  @ApiBearerAuth('bearer')
  @ApiCookieAuth('cookie')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Create investment plan (ADMIN only)' })
  @Roles(RoleName.ADMIN)
  @RequirePermissions('investment_plans.create')
  async create(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: CreateInvestmentPlanDto,
    @Req() req: Request,
  ) {
    const data = await this.investmentPlansService.create(actor, dto, {
      ipAddress: extractClientIp(req),
      userAgent: extractUserAgent(req),
    });
    return {
      success: true,
      message: 'Investment plan created successfully',
      data,
    };
  }

  @Patch('admin/investment-plans/:id')
  @ApiBearerAuth('bearer')
  @ApiCookieAuth('cookie')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Update investment plan (ADMIN only)' })
  @Roles(RoleName.ADMIN)
  @RequirePermissions('investment_plans.update')
  async update(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateInvestmentPlanDto,
    @Req() req: Request,
  ) {
    const data = await this.investmentPlansService.update(actor, id, dto, {
      ipAddress: extractClientIp(req),
      userAgent: extractUserAgent(req),
    });
    return {
      success: true,
      message: 'Investment plan updated successfully',
      data,
    };
  }

  @Patch('admin/investment-plans/:id/status')
  @ApiBearerAuth('bearer')
  @ApiCookieAuth('cookie')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Activate or deactivate investment plan (ADMIN only)' })
  @Roles(RoleName.ADMIN)
  @RequirePermissions('investment_plans.update')
  async updateStatus(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdatePlanStatusDto,
    @Req() req: Request,
  ) {
    const data = await this.investmentPlansService.updateStatus(
      actor,
      id,
      dto.status,
      {
        ipAddress: extractClientIp(req),
        userAgent: extractUserAgent(req),
      },
    );
    return {
      success: true,
      message: 'Investment plan status updated successfully',
      data,
    };
  }

  @Delete('admin/investment-plans/:id')
  @ApiBearerAuth('bearer')
  @ApiCookieAuth('cookie')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Delete investment plan (ADMIN only)' })
  @Roles(RoleName.ADMIN)
  @RequirePermissions('investment_plans.delete')
  async remove(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
  ) {
    const data = await this.investmentPlansService.remove(actor, id, {
      ipAddress: extractClientIp(req),
      userAgent: extractUserAgent(req),
    });
    return {
      success: true,
      message: 'Investment plan deleted successfully',
      data,
    };
  }
}
