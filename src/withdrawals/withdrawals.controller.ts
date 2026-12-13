import {
  Body,
  Controller,
  Get,
  Header,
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
import { Roles } from '../common/decorators/roles.decorator.js';
import { WithdrawalStatus } from '../common/enums/investment.enum.js';
import { RoleName } from '../common/enums/role-name.enum.js';
import { PermissionsGuard } from '../common/guards/permissions.guard.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface.js';
import {
  extractClientIp,
  extractUserAgent,
} from '../common/utils/request-metadata.util.js';
import {
  CreateWithdrawalDto,
  ProcessWithdrawalDto,
} from './dto/withdrawal.dto.js';
import {
  WithdrawalsService,
  isWithdrawalDaySunday,
} from './withdrawals.service.js';

@ApiTags('Withdrawals')
@ApiBearerAuth('bearer')
@ApiCookieAuth('cookie')
@Controller('api/v1')
@UseGuards(RolesGuard, PermissionsGuard)
export class WithdrawalsController {
  constructor(private readonly withdrawalsService: WithdrawalsService) {}

  @Get('withdrawals/window')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Check if weekly Sunday withdrawal window is open' })
  @Roles(RoleName.AGENT, RoleName.STAR, RoleName.ADMIN, RoleName.EMPLOYEE)
  getWindowStatus() {
    const now = new Date();
    const isSunday = isWithdrawalDaySunday(now);
    const dhakaDate = new Date(now.getTime() + 6 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    return {
      success: true,
      message: 'Withdrawal window status retrieved',
      data: {
        isSunday,
        withdrawalDay: 'Sunday',
        timezone: 'Asia/Dhaka',
        dhakaDate,
      },
    };
  }

  @Post('withdrawals')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Submit weekly commission withdrawal (Sunday only)' })
  @Roles(RoleName.AGENT, RoleName.STAR)
  @RequirePermissions('withdrawals.create')
  async create(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: CreateWithdrawalDto,
    @Req() req: Request,
  ) {
    const data = await this.withdrawalsService.create(actor, dto, {
      ipAddress: extractClientIp(req),
      userAgent: extractUserAgent(req),
    });
    return {
      success: true,
      message: 'Withdrawal request submitted successfully',
      data,
    };
  }

  @Get('withdrawals/my')
  @ApiOperation({ summary: 'List authenticated agent withdrawal history' })
  @Roles(RoleName.AGENT, RoleName.STAR)
  @RequirePermissions('withdrawals.view')
  async myWithdrawals(
    @CurrentUser() actor: AuthenticatedUser,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('status') status?: WithdrawalStatus,
  ) {
    const parsedPage = page ? Number(page) : 1;
    const parsedLimit = limit ? Number(limit) : 20;
    const data = await this.withdrawalsService.findMyWithdrawals(actor.id, {
      page: Number.isSafeInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1,
      limit: Number.isSafeInteger(parsedLimit) && parsedLimit > 0 ? parsedLimit : 20,
      status,
    });
    return {
      success: true,
      message: 'Withdrawal history retrieved successfully',
      data,
    };
  }

  @Get('admin/withdrawals')
  @ApiOperation({ summary: 'List all withdrawal requests (ADMIN only)' })
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('withdrawals.view')
  async listAdmin(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('status') status?: WithdrawalStatus,
  ) {
    const parsedPage = page ? Number(page) : 1;
    const parsedLimit = limit ? Number(limit) : 20;
    const data = await this.withdrawalsService.findAllAdmin({
      page: Number.isSafeInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1,
      limit: Number.isSafeInteger(parsedLimit) && parsedLimit > 0 ? parsedLimit : 20,
      status,
    });
    return {
      success: true,
      message: 'Admin withdrawals retrieved successfully',
      data,
    };
  }

  @Patch('admin/withdrawals/:id/approve')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Approve withdrawal request (ADMIN only)' })
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('withdrawals.approve')
  async approve(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ProcessWithdrawalDto,
    @Req() req: Request,
  ) {
    const data = await this.withdrawalsService.approve(
      actor,
      id,
      dto.adminRemarks,
      {
        ipAddress: extractClientIp(req),
        userAgent: extractUserAgent(req),
      },
    );
    return {
      success: true,
      message: 'Withdrawal approved successfully',
      data,
    };
  }

  @Patch('admin/withdrawals/:id/reject')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Reject withdrawal request and release balance (ADMIN only)' })
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('withdrawals.approve')
  async reject(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ProcessWithdrawalDto,
    @Req() req: Request,
  ) {
    const data = await this.withdrawalsService.reject(
      actor,
      id,
      dto.adminRemarks,
      {
        ipAddress: extractClientIp(req),
        userAgent: extractUserAgent(req),
      },
    );
    return {
      success: true,
      message: 'Withdrawal rejected and balance restored',
      data,
    };
  }
}
