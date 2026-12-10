import { Body, Controller, Get, Param, ParseIntPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { RequirePermissions } from '../common/decorators/permissions.decorator.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { RoleName } from '../common/enums/role-name.enum.js';
import { PermissionsGuard } from '../common/guards/permissions.guard.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface.js';
import { CreateSecurityDepositPaymentDto, RejectSecurityDepositPaymentDto } from './dto/security-deposit.dto.js';
import { SecurityDepositsService } from './security-deposits.service.js';

@ApiTags('Agent security deposits')
@ApiBearerAuth('bearer')
@ApiCookieAuth('cookie')
@Controller('api/v1')
@UseGuards(RolesGuard, PermissionsGuard)
export class SecurityDepositsController {
  constructor(private readonly service: SecurityDepositsService) {}

  @Get('agent/security-deposit')
  @Roles(RoleName.AGENT)
  @RequirePermissions('mfs_transactions.view')
  async context(@CurrentUser() user: AuthenticatedUser) {
    return { success: true, data: await this.service.agentContext(user.id) };
  }

  @Get('agent/security-deposit/history')
  @Roles(RoleName.AGENT)
  @RequirePermissions('mfs_transactions.view')
  async history(@CurrentUser() user: AuthenticatedUser) {
    const data = await this.service.agentContext(user.id);
    return { success: true, data: data.history };
  }

  @Post('agent/security-deposit/payments')
  @ApiSecurity('csrf')
  @Roles(RoleName.AGENT)
  @RequirePermissions('mfs_transactions.create')
  async submit(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateSecurityDepositPaymentDto) {
    return { success: true, message: 'Security deposit payment submitted for verification', data: await this.service.create(user.id, dto) };
  }

  @Get('admin/security-deposit/payments')
  @Roles(RoleName.ADMIN)
  @RequirePermissions('users.view')
  async list(@Query('status') status?: string, @Query('agentId') agentId?: string, @Query('categoryId') categoryId?: string, @Query('paymentMethodId') paymentMethodId?: string, @Query('search') search?: string, @Query('from') from?: string, @Query('to') to?: string) {
    const data = await this.service.listAdmin({ status, agentId: agentId ? Number(agentId) : undefined, categoryId: categoryId ? Number(categoryId) : undefined, paymentMethodId: paymentMethodId ? Number(paymentMethodId) : undefined, search, from, to });
    return { success: true, data };
  }

  @Post('admin/security-deposit/payments/:id/approve')
  @ApiSecurity('csrf')
  @Roles(RoleName.ADMIN)
  @RequirePermissions('users.update')
  async approve(@CurrentUser() admin: AuthenticatedUser, @Param('id', ParseIntPipe) id: number) {
    return { success: true, message: 'Security deposit approved and recorded separately from available balance; services are unlocked', data: await this.service.review(admin, id, 'approve') };
  }

  @Post('admin/security-deposit/payments/:id/reject')
  @ApiSecurity('csrf')
  @Roles(RoleName.ADMIN)
  @RequirePermissions('users.update')
  async reject(@CurrentUser() admin: AuthenticatedUser, @Param('id', ParseIntPipe) id: number, @Body() dto: RejectSecurityDepositPaymentDto) {
    return { success: true, message: 'Security deposit payment rejected', data: await this.service.review(admin, id, 'reject', dto.rejectionReason) };
  }
}
