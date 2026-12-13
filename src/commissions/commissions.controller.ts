import {
  Body,
  Controller,
  Get,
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
import { CommissionStatus } from '../common/enums/investment.enum.js';
import { RoleName } from '../common/enums/role-name.enum.js';
import { PermissionsGuard } from '../common/guards/permissions.guard.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface.js';
import {
  extractClientIp,
  extractUserAgent,
} from '../common/utils/request-metadata.util.js';
import { CommissionsService } from './commissions.service.js';
import {
  GenerateCommissionsDto,
  UpsertCommissionSettingDto,
} from './dto/commission.dto.js';

@ApiTags('Commissions')
@ApiBearerAuth('bearer')
@ApiCookieAuth('cookie')
@Controller('api/v1')
@UseGuards(RolesGuard, PermissionsGuard)
export class CommissionsController {
  constructor(private readonly commissionsService: CommissionsService) {}

  @Get('commissions/summary')
  @ApiOperation({ summary: 'Get authenticated agent commission overview summary' })
  @Roles(RoleName.AGENT, RoleName.STAR)
  @RequirePermissions('commissions.view')
  async summary(@CurrentUser() actor: AuthenticatedUser) {
    const data = await this.commissionsService.getAgentSummary(actor.id);
    return {
      success: true,
      message: 'Commission summary retrieved successfully',
      data,
    };
  }

  @Get('commissions/my')
  @ApiOperation({ summary: 'List authenticated agent commission history' })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'status', required: false, enum: CommissionStatus })
  @ApiQuery({ name: 'dateFrom', required: false, type: String })
  @ApiQuery({ name: 'dateTo', required: false, type: String })
  @ApiQuery({ name: 'search', required: false, type: String })
  @Roles(RoleName.AGENT, RoleName.STAR)
  @RequirePermissions('commissions.view')
  async myCommissions(
    @CurrentUser() actor: AuthenticatedUser,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('status') status?: CommissionStatus,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('search') search?: string,
  ) {
    const parsedPage = page ? Number(page) : 1;
    const parsedLimit = limit ? Number(limit) : 20;
    const data = await this.commissionsService.findMyCommissions(actor.id, {
      page: Number.isSafeInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1,
      limit: Number.isSafeInteger(parsedLimit) && parsedLimit > 0 ? parsedLimit : 20,
      status,
      dateFrom,
      dateTo,
      search,
    });
    return {
      success: true,
      message: 'Commission history retrieved successfully',
      data,
    };
  }

  @Get('admin/commissions')
  @ApiOperation({ summary: 'List all agent commissions (ADMIN only)' })
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('commissions.view')
  async listAdmin(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('status') status?: CommissionStatus,
    @Query('agentId') agentId?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    const data = await this.commissionsService.findAllAdmin({
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 20,
      status,
      agentId: agentId ? Number(agentId) : undefined,
      dateFrom,
      dateTo,
    });
    return {
      success: true,
      message: 'All commissions retrieved successfully',
      data,
    };
  }

  @Get('admin/commission-settings')
  @ApiOperation({ summary: 'List agent commission rate settings (ADMIN only)' })
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('commissions.manage')
  async listSettings() {
    const data = await this.commissionsService.listCommissionSettings();
    return {
      success: true,
      message: 'Commission settings retrieved successfully',
      data,
    };
  }

  @Post('admin/commission-settings')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Set individual agent commission rate (ADMIN only)' })
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('commissions.manage')
  async setRate(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: UpsertCommissionSettingDto,
    @Req() req: Request,
  ) {
    const data = await this.commissionsService.setAgentCommissionRate(
      actor,
      dto,
      {
        ipAddress: extractClientIp(req),
        userAgent: extractUserAgent(req),
      },
    );
    return {
      success: true,
      message: 'Agent commission rate saved successfully',
      data,
    };
  }

  @Post('admin/commissions/generate')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Trigger daily commission generation (ADMIN only)' })
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('commissions.manage')
  async generate(@Body() dto: GenerateCommissionsDto) {
    const data = await this.commissionsService.generateDailyCommissions(
      dto.date,
    );
    return {
      success: true,
      message: 'Daily commission generation completed',
      data,
    };
  }
}
