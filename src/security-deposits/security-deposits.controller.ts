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
import { CreateSecurityDepositReturnDto, ProcessSecurityDepositReturnDto } from './dto/security-deposit-return.dto.js';
import { SecurityDepositsService } from './security-deposits.service.js';
import { SecurityDepositReturnStatus } from './entities/security-deposit-return.entity.js';

@ApiTags('Agent security deposits')
@ApiBearerAuth('bearer')
@ApiCookieAuth('cookie')
@Controller('api/v1')
@UseGuards(RolesGuard, PermissionsGuard)
export class SecurityDepositsController {
  constructor(private readonly service: SecurityDepositsService) { }

  @Get('agent/security-deposit')
  @Roles(RoleName.AGENT, RoleName.STAR)
  async context(@CurrentUser() user: AuthenticatedUser) {
    return { success: true, data: await this.service.agentContext(user.id) };
  }

  @Get('agent/security-deposit/history')
  @Roles(RoleName.AGENT, RoleName.STAR)
  async history(@CurrentUser() user: AuthenticatedUser) {
    const data = await this.service.agentContext(user.id);
    return { success: true, data: data.history };
  }

  @Get('agent/security-deposit/returns')
  @Roles(RoleName.AGENT, RoleName.STAR)
  async returnContext(@CurrentUser() user: AuthenticatedUser) {
    return { success: true, data: await this.service.agentReturnContext(user.id) };
  }

  @Post('agent/security-deposit/returns')
  @ApiSecurity('csrf')
  @Roles(RoleName.AGENT, RoleName.STAR)
  @RequirePermissions('mfs_transactions.create')
  async requestReturn(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateSecurityDepositReturnDto) {
    return { success: true, message: 'Security deposit return request submitted for admin review', data: await this.service.requestReturn(user.id, dto) };
  }

  @Get('admin/security-deposit/returns')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('users.view')
  async listReturns(@Query('status') status?: SecurityDepositReturnStatus) {
    return { success: true, data: await this.service.listAdminReturns(status) };
  }

  @Get('admin/security-deposit/balances')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('users.view')
  async listDepositBalances() {
    return { success: true, data: await this.service.listAdminDepositBalances() };
  }

  @Post('admin/security-deposit/returns/:id/approve')
  @ApiSecurity('csrf')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('mfs_transactions.manage')
  async approveReturn(@CurrentUser() admin: AuthenticatedUser, @Param('id', ParseIntPipe) id: number, @Body() dto: ProcessSecurityDepositReturnDto) {
    return { success: true, message: 'Security deposit returned; amount removed from the agent deposit balance', data: await this.service.reviewReturn(admin, id, 'approve', dto.adminRemarks) };
  }

  @Post('admin/security-deposit/returns/:id/reject')
  @ApiSecurity('csrf')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('mfs_transactions.manage')
  async rejectReturn(@CurrentUser() admin: AuthenticatedUser, @Param('id', ParseIntPipe) id: number, @Body() dto: ProcessSecurityDepositReturnDto) {
    return { success: true, message: 'Security deposit return request rejected', data: await this.service.reviewReturn(admin, id, 'reject', dto.adminRemarks) };
  }

  @Post('agent/security-deposit/payments')
  @ApiSecurity('csrf')
  @Roles(RoleName.AGENT, RoleName.STAR)
  @RequirePermissions('security_deposit_payments.create')
  async submit(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateSecurityDepositPaymentDto) {
    return { success: true, message: 'Security deposit payment submitted for verification', data: await this.service.create(user.id, dto) };
  }

  @Get('admin/security-deposit/payments')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('users.view')
  async list(@Query('status') status?: string, @Query('agentId') agentId?: string, @Query('categoryId') categoryId?: string, @Query('paymentMethodId') paymentMethodId?: string, @Query('search') search?: string, @Query('from') from?: string, @Query('to') to?: string) {
    const data = await this.service.listAdmin({ status, agentId: agentId ? Number(agentId) : undefined, categoryId: categoryId ? Number(categoryId) : undefined, paymentMethodId: paymentMethodId ? Number(paymentMethodId) : undefined, search, from, to });
    return { success: true, data };
  }

  @Get('admin/security-deposit/payments/:id')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('users.view')
  async getAdminPayment(@Param('id', ParseIntPipe) id: number) {
    return { success: true, data: await this.service.getAdminPayment(id) };
  }

  @Post('admin/security-deposit/payments/:id/approve')
  @ApiSecurity('csrf')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('mfs_transactions.manage')
  async approve(@CurrentUser() admin: AuthenticatedUser, @Param('id', ParseIntPipe) id: number) {
    return { success: true, message: 'Security deposit approved and added to the agent available balance and deposit limit', data: await this.service.review(admin, id, 'approve') };
  }

  @Post('admin/security-deposit/payments/:id/reject')
  @ApiSecurity('csrf')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('mfs_transactions.manage')
  async reject(@CurrentUser() admin: AuthenticatedUser, @Param('id', ParseIntPipe) id: number, @Body() dto: RejectSecurityDepositPaymentDto) {
    return { success: true, message: 'Security deposit payment rejected', data: await this.service.review(admin, id, 'reject', dto.rejectionReason) };
  }
}
