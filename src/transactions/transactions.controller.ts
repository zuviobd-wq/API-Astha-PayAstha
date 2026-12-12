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
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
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
import { CompleteAgentTransactionDto, CreateAgentTransactionDto, RejectAgentTransactionDto } from './dto/transaction.dto.js';
import { TransactionsService } from './transactions.service.js';

@ApiTags('Transactions & Daily Limits')
@ApiBearerAuth('bearer')
@ApiCookieAuth('cookie')
@Controller('api/v1')
@UseGuards(RolesGuard, PermissionsGuard)
export class TransactionsController {
  constructor(private readonly transactionsService: TransactionsService) {}

  @Get('transactions/limit')
  @ApiOperation({ summary: 'Get authenticated agent 24-hour transaction limit status' })
  @Roles(RoleName.AGENT, RoleName.STAR)
  @RequirePermissions('transactions.view')
  async getMyLimit(@CurrentUser() actor: AuthenticatedUser) {
    const data = await this.transactionsService.getDailyLimitStatus(actor.id);
    return {
      success: true,
      message: 'Daily transaction limit retrieved successfully',
      data,
    };
  }

  @Post('transactions')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Submit a transaction validated against 24-hour investment limit' })
  @Roles(RoleName.AGENT, RoleName.STAR)
  @RequirePermissions('transactions.create')
  async create(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: CreateAgentTransactionDto,
    @Req() req: Request,
  ) {
    const data = await this.transactionsService.create(actor, dto, {
      ipAddress: extractClientIp(req),
      userAgent: extractUserAgent(req),
    });
    return {
      success: true,
      message: 'Transaction request submitted and is pending admin processing',
      data,
    };
  }

  @Get('transactions/my')
  @ApiOperation({ summary: 'List authenticated agent transactions' })
  @Roles(RoleName.AGENT, RoleName.STAR)
  @RequirePermissions('transactions.view')
  async myTransactions(
    @CurrentUser() actor: AuthenticatedUser,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const data = await this.transactionsService.findMyTransactions(actor.id, {
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 20,
    });
    return {
      success: true,
      message: 'My transactions retrieved successfully',
      data,
    };
  }

  @Get('admin/transactions')
  @ApiOperation({ summary: 'List all agent transactions (ADMIN only)' })
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('transactions.manage')
  async listAdmin(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('agentId') agentId?: string,
  ) {
    const data = await this.transactionsService.findAllAdmin({
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 20,
      agentId: agentId ? Number(agentId) : undefined,
    });
    return {
      success: true,
      message: 'All transactions retrieved successfully',
      data,
    };
  }

  @Patch('admin/transactions/:id/complete')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Mark a pending agent payout as paid after sending funds' })
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('transactions.manage')
  async completeAdmin(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CompleteAgentTransactionDto,
    @Req() req: Request,
  ) {
    const data = await this.transactionsService.completeAdmin(id, admin, dto, {
      ipAddress: extractClientIp(req), userAgent: extractUserAgent(req),
    });
    return { success: true, message: 'Payout marked as completed', data };
  }

  @Patch('admin/transactions/:id/reject')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Reject a pending agent payout request' })
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('transactions.manage')
  async rejectAdmin(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: RejectAgentTransactionDto,
    @Req() req: Request,
  ) {
    const data = await this.transactionsService.rejectAdmin(id, admin, dto, {
      ipAddress: extractClientIp(req), userAgent: extractUserAgent(req),
    });
    return { success: true, message: 'Payout request rejected', data };
  }
}
