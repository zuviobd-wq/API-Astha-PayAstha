import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { RequirePermissions } from '../common/decorators/permissions.decorator.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { RoleName } from '../common/enums/role-name.enum.js';
import { PermissionsGuard } from '../common/guards/permissions.guard.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface.js';
import { extractClientIp, extractUserAgent } from '../common/utils/request-metadata.util.js';
import { CreateAgentPaymentAccountDto, UpdateAgentPaymentAccountDto } from './agent-payment-accounts.dto.js';
import { AgentPaymentAccountsService } from './agent-payment-accounts.service.js';

@ApiTags('Agent Payment Accounts')
@ApiBearerAuth()
@UseGuards(RolesGuard, PermissionsGuard)
@Controller('api/v1')
export class AgentPaymentAccountsController {
  constructor(private readonly service: AgentPaymentAccountsService) {}

  @Get('agent/payment-accounts')
  @Roles(RoleName.AGENT, RoleName.STAR)
  @RequirePermissions('mfs_transactions.view')
  @ApiOperation({ summary: 'List the signed-in agent’s payout accounts' })
  async listMine(@CurrentUser() actor: AuthenticatedUser) {
    return { success: true, message: 'Agent payment accounts loaded', data: await this.service.listMine(actor.id) };
  }

  @Post('agent/payment-accounts')
  @Roles(RoleName.AGENT, RoleName.STAR)
  @RequirePermissions('mfs_transactions.create')
  @ApiSecurity('csrf')
  async create(@CurrentUser() actor: AuthenticatedUser, @Body() dto: CreateAgentPaymentAccountDto, @Req() req: Request) {
    const data = await this.service.create(actor, dto, { ipAddress: extractClientIp(req), userAgent: extractUserAgent(req) });
    return { success: true, message: 'Payment account saved', data };
  }

  @Patch('agent/payment-accounts/:id')
  @Roles(RoleName.AGENT, RoleName.STAR)
  @RequirePermissions('mfs_transactions.create')
  @ApiSecurity('csrf')
  async update(@CurrentUser() actor: AuthenticatedUser, @Param('id', ParseIntPipe) id: number, @Body() dto: UpdateAgentPaymentAccountDto, @Req() req: Request) {
    const data = await this.service.update(actor, id, dto, { ipAddress: extractClientIp(req), userAgent: extractUserAgent(req) });
    return { success: true, message: 'Payment account updated', data };
  }

  @Delete('agent/payment-accounts/:id')
  @Roles(RoleName.AGENT, RoleName.STAR)
  @RequirePermissions('mfs_transactions.create')
  @ApiSecurity('csrf')
  async remove(@CurrentUser() actor: AuthenticatedUser, @Param('id', ParseIntPipe) id: number, @Req() req: Request) {
    const data = await this.service.remove(actor, id, { ipAddress: extractClientIp(req), userAgent: extractUserAgent(req) });
    return { success: true, message: 'Payment account removed', data };
  }

  @Get('admin/agents/:agentId/payment-accounts')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('mfs_transactions.manage')
  @ApiOperation({ summary: 'Admin: view an agent’s saved payout accounts' })
  async listForAdmin(@Param('agentId', ParseIntPipe) agentId: number) {
    return { success: true, message: 'Agent payment accounts loaded', data: await this.service.listForAdmin(agentId) };
  }
}
