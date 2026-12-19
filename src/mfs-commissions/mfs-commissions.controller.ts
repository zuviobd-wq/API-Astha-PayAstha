import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  Res,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { RequirePermissions } from '../common/decorators/permissions.decorator.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import {
  MfsChannelCode,
  MfsTransactionStatus,
  MfsTransactionType,
} from '../common/enums/investment.enum.js';
import { RoleName } from '../common/enums/role-name.enum.js';
import { PermissionsGuard } from '../common/guards/permissions.guard.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface.js';
import {
  extractClientIp,
  extractUserAgent,
} from '../common/utils/request-metadata.util.js';
import {
  CreateMfsTransactionMessageDto,
} from './dto/create-mfs-transaction-message.dto.js';
import { MfsTransactionChatGateway } from './mfs-transaction-chat.gateway.js';
import {
  CreateAdminCashInDto,
  CreateAdminCashOperationRequestDto,
  CreateMfsTransactionDto,
  CreateAdminCashOutDto,
  CreateAgentCashInRequestDto,
  RejectAgentCashInRequestDto,
  SubmitAdminCashOperationProofDto,
  UpdateMfsTransactionStatusDto,
  UpdatePaymentChannelDto,
  UpsertMfsCommissionSettingDto,
  VerifyMfsTransactionDto,
} from './dto/mfs-commission.dto.js';
import { MfsCommissionsService } from './mfs-commissions.service.js';

interface UploadedMfsImage {
  buffer: Buffer;
  mimetype: string;
  originalname: string;
}

function parsePositiveInt(value?: string): number | undefined {
  if (!value) return undefined;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined;
}

@ApiTags('MFS Transaction Commissions')
@ApiBearerAuth()
@UseGuards(RolesGuard, PermissionsGuard)
@Controller('api/v1')
export class MfsCommissionsController {
  constructor(
    private readonly mfsService: MfsCommissionsService,
    private readonly transactionChatGateway: MfsTransactionChatGateway,
  ) {}

  // ==================== AGENT ENDPOINTS ====================

  @Get('mfs/channels')
  @Roles(RoleName.AGENT, RoleName.STAR)
  @RequirePermissions('mfs_transactions.view')
  @ApiOperation({ summary: 'List active authorized MFS merchant channels' })
  async listActiveChannels() {
    const data = await this.mfsService.listPaymentChannels(true);
    return { success: true, message: 'Active MFS channels loaded', data };
  }

  @Get('mfs/summary')
  @Roles(RoleName.AGENT, RoleName.STAR)
  @RequirePermissions('mfs_transactions.view')
  @ApiOperation({
    summary: 'Get agent MFS transaction commission summary & daily limit',
  })
  async getMySummary(@CurrentUser() user: AuthenticatedUser) {
    const data = await this.mfsService.getAgentDashboardSummaryByEmail(user.email);
    return { success: true, message: 'MFS commission summary loaded', data };
  }

  @Get('admin/dashboard-summary')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('mfs_transactions.manage')
  @ApiOperation({ summary: 'Admin dashboard lifetime transaction summary by category and agent' })
  async getAdminDashboardSummary() {
    const data = await this.mfsService.getAdminDashboardSummary();
    return { success: true, message: 'Admin dashboard summary loaded', data };
  }

  @Get('mfs/daily-limit')
  @Roles(RoleName.AGENT, RoleName.STAR)
  @RequirePermissions('mfs_transactions.view')
  @ApiOperation({ summary: 'Get agent MFS daily transaction limit status' })
  async getMyDailyLimit(@CurrentUser() user: AuthenticatedUser) {
    const data = await this.mfsService.getAgentDailyLimitStatus(user.id);
    return { success: true, message: 'MFS daily limit loaded', data };
  }

  @Get('mfs/balance')
  @Roles(RoleName.AGENT, RoleName.STAR)
  @RequirePermissions('mfs_transactions.view')
  @ApiOperation({ summary: 'Get current and reserved agent account balance' })
  async getMyBalance(@CurrentUser() user: AuthenticatedUser) {
    const data = await this.mfsService.getAgentBalance(user.id);
    return { success: true, message: 'Agent balance loaded', data };
  }

  @Post('mfs/transactions')
  @Roles(RoleName.AGENT, RoleName.STAR)
  @ApiOperation({
    summary: 'Submit a new MFS Cash-In or Cash-Out transaction',
  })
  async createTransaction(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateMfsTransactionDto,
    @Req() req: Request,
  ) {
    const requiredPermission = dto.transactionType === MfsTransactionType.CASH_IN
      ? 'mfs_transactions.cash_in.create'
      : 'mfs_transactions.create';
    if (!user.permissions.includes(requiredPermission)) {
      throw new ForbiddenException('You do not have permission to submit this transaction type');
    }
    const data = await this.mfsService.createAgentTransaction(
      user,
      dto,
      { ipAddress: extractClientIp(req), userAgent: extractUserAgent(req) },
    );
    return {
      success: true,
      message: 'MFS transaction submitted for verification',
      data,
    };
  }

  @Post('agent/cash-in-requests')
  @Roles(RoleName.AGENT, RoleName.STAR)
  @RequirePermissions('mfs_transactions.cash_in.create')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Submit a Tier A Cash-in request with payment proof' })
  async createAgentCashInRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateAgentCashInRequestDto,
    @Req() req: Request,
  ) {
    const data = await this.mfsService.createAgentCashInRequest(user, dto, {
      ipAddress: extractClientIp(req), userAgent: extractUserAgent(req),
    });
    return { success: true, message: 'Cash-in request submitted for review', data };
  }

  @Get('agent/cash-in-requests')
  @Roles(RoleName.AGENT, RoleName.STAR)
  @RequirePermissions('mfs_transactions.view')
  @ApiOperation({ summary: 'List the authenticated agent’s Cash-in requests' })
  async listMyCashInRequests(
    @CurrentUser() user: AuthenticatedUser,
    @Query('status') status?: MfsTransactionStatus,
    @Query('search') search?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const data = await this.mfsService.listTransactions({
      agentId: user.id,
      transactionType: MfsTransactionType.CASH_IN,
      cashInRequestOnly: true,
      status,
      search,
      dateFrom,
      dateTo,
      page: parsePositiveInt(page),
      limit: parsePositiveInt(limit),
    });
    return { success: true, message: 'Cash-in requests loaded', data };
  }

  @Get('agent/admin-balance-operations')
  @Roles(RoleName.AGENT, RoleName.STAR)
  @RequirePermissions('mfs_transactions.view')
  @ApiOperation({ summary: 'List admin balance operations awaiting this agent acknowledgement' })
  async listMyAdminBalanceOperations(@CurrentUser() user: AuthenticatedUser) {
    const data = await this.mfsService.listMyAdminBalanceOperations(user.id);
    return { success: true, message: 'Admin balance operations loaded', data };
  }

  @Get('agent/admin-cash-operation-requests')
  @Roles(RoleName.AGENT, RoleName.STAR)
  @RequirePermissions('mfs_transactions.view')
  @ApiOperation({ summary: 'List active admin cash operation requests for the signed-in agent' })
  async listMyAdminCashOperationRequests(@CurrentUser() user: AuthenticatedUser) {
    const data = await this.mfsService.listMyAdminCashOperationRequests(user.id);
    return { success: true, message: 'Cash operation requests loaded', data };
  }

  @Post('agent/admin-cash-operation-requests/:id/confirm')
  @Roles(RoleName.AGENT, RoleName.STAR)
  @RequirePermissions('mfs_transactions.view')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Confirm receipt of an admin cash-in request and credit agent balance' })
  async confirmAdminCashInRequest(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
  ) {
    const result = await this.mfsService.confirmAdminCashInRequest(actor, id, {
      ipAddress: extractClientIp(req),
      userAgent: extractUserAgent(req),
    });
    if (result.message) {
      this.transactionChatGateway.publishMessage(result.message);
    }
    this.transactionChatGateway.publishCashOperationDecision(result.transaction);
    return {
      success: true,
      message: 'Cash-in confirmed and credited to your available balance',
      data: result.transaction,
    };
  }

  @Post('agent/admin-cash-operation-requests/:id/proof')
  @Roles(RoleName.AGENT, RoleName.STAR)
  @RequirePermissions('mfs_transactions.view')
  @ApiSecurity('csrf')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('attachment', {
    limits: { fileSize: 5 * 1024 * 1024, files: 1, fieldSize: 10 * 1024, fields: 30, parts: 32 },
    fileFilter: (_request, file, callback) => {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) {
        callback(new BadRequestException('Attachment must be PNG, JPG, or WEBP.'), false);
        return;
      }
      callback(null, true);
    },
  }))
  @ApiOperation({ summary: 'Submit private payment proof for an admin cash operation request' })
  async submitAdminCashOperationProof(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: SubmitAdminCashOperationProofDto,
    @UploadedFile() file: UploadedMfsImage | undefined,
    @Req() req: Request,
  ) {
    const result = await this.mfsService.submitAdminCashOperationProof(actor, id, dto, file, {
      ipAddress: extractClientIp(req),
      userAgent: extractUserAgent(req),
    });
    this.transactionChatGateway.publishMessage(result.message);
    this.transactionChatGateway.publishCashOperationProof(result.transaction);
    return { success: true, message: 'Payment proof submitted for admin review', data: result.transaction };
  }

  @Get('agent/cash-operation-requests/:id/proof')
  @Roles(RoleName.AGENT, RoleName.STAR)
  @RequirePermissions('mfs_transactions.view')
  async getAgentCashOperationProof(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Query('download') download: string | undefined,
    @Res() response: Response,
  ) {
    const file = await this.mfsService.getAdminCashOperationProof(actor, id);
    const disposition = download === '1' || download === 'true' ? 'attachment' : 'inline';
    response.set({
      'Content-Type': file.mimeType,
      'Content-Length': file.buffer.length.toString(),
      'Content-Disposition': `${disposition}; filename="${file.fileName}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    response.send(file.buffer);
  }

  @Post('agent/admin-balance-operations/:id/acknowledge')
  @Roles(RoleName.AGENT, RoleName.STAR)
  @RequirePermissions('mfs_transactions.view')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Acknowledge an admin balance operation without changing the balance again' })
  async acknowledgeMyAdminBalanceOperation(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
  ) {
    const data = await this.mfsService.acknowledgeAdminBalanceOperation(user, id, {
      ipAddress: extractClientIp(req), userAgent: extractUserAgent(req),
    });
    return { success: true, message: 'Admin balance operation acknowledged', data };
  }

  @Get('agent/notifications')
  @Roles(RoleName.AGENT, RoleName.STAR)
  @RequirePermissions('mfs_transactions.view')
  @ApiOperation({ summary: 'List notifications for the authenticated agent' })
  async listMyNotifications(@CurrentUser() user: AuthenticatedUser, @Query('limit') limit?: string) {
    const data = await this.mfsService.getAgentNotifications(user.id, parsePositiveInt(limit) ?? 50);
    return { success: true, message: 'Agent notifications loaded', data };
  }

  @Get('agent/notifications/history')
  @Roles(RoleName.AGENT, RoleName.STAR)
  @RequirePermissions('mfs_transactions.view')
  @ApiOperation({ summary: 'List all notifications for the authenticated agent with pagination' })
  async listMyNotificationHistory(
    @CurrentUser() user: AuthenticatedUser,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
  ) {
    const data = await this.mfsService.getAgentNotificationHistory(
      user.id,
      parsePositiveInt(page) ?? 1,
      parsePositiveInt(limit) ?? 20,
      search,
    );
    return { success: true, message: 'Agent notification history loaded', data };
  }

  @Patch('agent/notifications/read-all')
  @Roles(RoleName.AGENT, RoleName.STAR)
  @RequirePermissions('mfs_transactions.view')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Mark all owned agent notifications as read' })
  async markAllMyNotificationsRead(@CurrentUser() user: AuthenticatedUser) {
    const data = await this.mfsService.markAllAgentNotificationsRead(user.id);
    return { success: true, message: 'All notifications marked read', data };
  }

  @Patch('agent/notifications/:id/read')
  @Roles(RoleName.AGENT, RoleName.STAR)
  @RequirePermissions('mfs_transactions.view')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Mark an owned agent notification as read' })
  async markMyNotificationRead(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseIntPipe) id: number) {
    const data = await this.mfsService.markAgentNotificationRead(user.id, id);
    return { success: true, message: 'Notification marked read', data };
  }

  @Get('mfs/transactions')
  @Roles(RoleName.AGENT, RoleName.STAR)
  @RequirePermissions('mfs_transactions.view')
  @ApiOperation({ summary: 'List authenticated agent MFS transactions' })
  async listMyTransactions(
    @CurrentUser() user: AuthenticatedUser,
    @Query('categoryId') categoryId?: string,
    @Query('channelCode') channelCode?: MfsChannelCode,
    @Query('transactionType') transactionType?: MfsTransactionType,
    @Query('status') status?: MfsTransactionStatus,
    @Query('search') search?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const agentId = await this.mfsService.getAgentIdByEmail(user.email);
    const data = await this.mfsService.listTransactions({
      agentId,
      categoryId: parsePositiveInt(categoryId),
      channelCode,
      transactionType,
      status,
      search,
      dateFrom,
      dateTo,
      page: parsePositiveInt(page),
      limit: parsePositiveInt(limit),
    });
    return { success: true, message: 'MFS transactions loaded', data };
  }

  @Get('mfs/commissions')
  @Roles(RoleName.AGENT, RoleName.STAR)
  @RequirePermissions('mfs_transactions.view')
  @ApiOperation({ summary: 'List authenticated agent MFS transaction commissions' })
  async listMyCommissions(
    @CurrentUser() user: AuthenticatedUser,
    @Query('channelCode') channelCode?: string,
    @Query('transactionType') transactionType?: MfsTransactionType,
    @Query('status') status?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const data = await this.mfsService.listTransactionCommissions({
      agentId: user.id,
      channelCode,
      transactionType,
      status,
      dateFrom,
      dateTo,
      search,
      page: parsePositiveInt(page),
      limit: parsePositiveInt(limit),
    });
    return { success: true, message: 'MFS commissions loaded', data };
  }

  // ==================== ADMIN ENDPOINTS ====================

  @Get('admin/cash-in-requests')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('mfs_transactions.manage')
  @ApiOperation({ summary: 'Admin: list agent Cash-in requests with verification details' })
  async listAdminCashInRequests(
    @Query('status') status?: MfsTransactionStatus,
    @Query('agentId') agentId?: string,
    @Query('categoryId') categoryId?: string,
    @Query('paymentMethodId') paymentMethodId?: string,
    @Query('search') search?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const data = await this.mfsService.listTransactions({
      cashInRequestOnly: true,
      transactionType: MfsTransactionType.CASH_IN,
      status,
      agentId: agentId ? Number(agentId) : undefined,
      categoryId: categoryId ? Number(categoryId) : undefined,
      paymentMethodId: paymentMethodId ? Number(paymentMethodId) : undefined,
      search,
      dateFrom,
      dateTo,
      page: parsePositiveInt(page),
      limit: parsePositiveInt(limit),
    });
    return { success: true, message: 'Cash-in requests loaded', data };
  }

  @Get('admin/cash-operation-requests')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('mfs_transactions.manage')
  @ApiOperation({ summary: 'Admin: list cash-in and cash-out requests awaiting review' })
  async listAdminCashOperationRequests(
    @Query('status') status?: MfsTransactionStatus,
    @Query('agentId') agentId?: string,
    @Query('transactionType') transactionType?: MfsTransactionType,
    @Query('amount') amount?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    if (amount !== undefined && (!Number.isFinite(Number(amount)) || Number(amount) < 0)) {
      throw new BadRequestException('Amount must be a non-negative number.');
    }
    const data = await this.mfsService.listTransactions({
      adminCashOperationRequestOnly: true,
      status,
      agentId: agentId ? Number(agentId) : undefined,
      transactionType,
      amount,
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
    });
    return { success: true, message: 'Cash operation requests loaded', data };
  }

  @Post('admin/agents/:agentId/cash-operation-requests')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('mfs_transactions.manage')
  @ApiSecurity('csrf')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('attachment', {
    limits: { fileSize: 5 * 1024 * 1024, files: 1, fieldSize: 10 * 1024, fields: 30, parts: 32 },
    fileFilter: (_request, file, callback) => {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) {
        callback(new BadRequestException('Payment screenshot must be PNG, JPG, or WEBP.'), false);
        return;
      }
      callback(null, true);
    },
  }))
  @ApiOperation({ summary: 'Admin: create an agent cash-in (with screenshot, immediate credit) or cash-out request' })
  async createAdminCashOperationRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Param('agentId', ParseIntPipe) agentId: number,
    @Body() dto: CreateAdminCashOperationRequestDto,
    @UploadedFile() file: UploadedMfsImage | undefined,
    @Req() req: Request,
  ) {
    const data = await this.mfsService.createAdminCashOperationRequest(user, agentId, dto, {
      ipAddress: extractClientIp(req),
      userAgent: extractUserAgent(req),
    }, file);
    if (data.status === MfsTransactionStatus.COMPLETED) {
      this.transactionChatGateway.publishCashOperationDecision(data);
    } else {
      this.transactionChatGateway.publishCashOperationRequest(data);
    }
    return {
      success: true,
      message: data.status === MfsTransactionStatus.COMPLETED
        ? 'Cash-in completed and credited to the agent balance'
        : 'Cash operation request sent to the agent',
      data,
    };
  }

  @Get('admin/agents/:agentId/cash-operation-limits')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('mfs_transactions.manage')
  @ApiOperation({ summary: 'Admin: get current backend-calculated cash operation limits for an agent' })
  async getAdminAgentCashOperationLimits(@Param('agentId', ParseIntPipe) agentId: number) {
    const data = await this.mfsService.getAdminAgentCashOperationLimits(agentId);
    return { success: true, message: 'Cash operation limits loaded', data };
  }

  @Post('admin/cash-operation-requests/:id/approve')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('mfs_transactions.verify')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Admin: approve payment proof and post cash operation to the ledger' })
  async approveAdminCashOperationRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: VerifyMfsTransactionDto,
    @Req() req: Request,
  ) {
    const data = await this.mfsService.verifyAndCompleteTransaction(user, id, dto, {
      ipAddress: extractClientIp(req),
      userAgent: extractUserAgent(req),
    }, new Date(), true);
    this.transactionChatGateway.publishCashOperationDecision(data);
    return { success: true, message: 'Cash operation request approved and ledger updated', data };
  }

  @Post('admin/cash-operation-requests/:id/reject')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('mfs_transactions.verify')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Admin: reject a cash operation request with a reason' })
  async rejectAdminCashOperationRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: RejectAgentCashInRequestDto,
    @Req() req: Request,
  ) {
    const data = await this.mfsService.rejectAdminCashOperationRequest(user, id, dto, {
      ipAddress: extractClientIp(req),
      userAgent: extractUserAgent(req),
    });
    this.transactionChatGateway.publishCashOperationDecision(data);
    return { success: true, message: 'Cash operation request rejected', data };
  }

  @Get('admin/cash-operation-requests/:id/proof')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('mfs_transactions.manage')
  async getAdminCashOperationProof(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Query('download') download: string | undefined,
    @Res() response: Response,
  ) {
    const file = await this.mfsService.getAdminCashOperationProof(actor, id);
    const disposition = download === '1' || download === 'true' ? 'attachment' : 'inline';
    response.set({
      'Content-Type': file.mimeType,
      'Content-Length': file.buffer.length.toString(),
      'Content-Disposition': `${disposition}; filename="${file.fileName}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    response.send(file.buffer);
  }

  @Post('admin/cash-in-requests/:id/approve')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('mfs_transactions.verify')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Admin: approve a Tier A agent Cash-in request' })
  async approveAgentCashInRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: VerifyMfsTransactionDto,
    @Req() req: Request,
  ) {
    const data = await this.mfsService.approveAgentCashInRequest(user, id, dto, {
      ipAddress: extractClientIp(req), userAgent: extractUserAgent(req),
    });
    return { success: true, message: 'Cash-in request approved and balance credited', data };
  }

  @Post('admin/cash-in-requests/:id/reject')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('mfs_transactions.verify')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Admin: reject a Cash-in request with a permanent reason' })
  async rejectAgentCashInRequest(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: RejectAgentCashInRequestDto,
    @Req() req: Request,
  ) {
    const data = await this.mfsService.rejectAgentCashInRequest(user, id, dto, {
      ipAddress: extractClientIp(req), userAgent: extractUserAgent(req),
    });
    return { success: true, message: 'Cash-in request rejected', data };
  }

  @Get('admin/agents/:agentId/balance-summary')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('mfs_transactions.manage')
  @ApiOperation({ summary: 'Admin: get agent profile and lifetime balance summary' })
  async getAdminAgentBalanceSummary(@Param('agentId', ParseIntPipe) agentId: number) {
    const data = await this.mfsService.getAdminAgentBalanceSummary(agentId);
    return { success: true, message: 'Agent balance summary loaded', data };
  }

  @Get('admin/cash-operations/agents')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('mfs_transactions.manage')
  @ApiOperation({ summary: 'Admin: list all agents with balances, cash-in/cash-out limits, and saved payment methods' })
  async listAdminCashOperationAgents() {
    const data = await this.mfsService.listAdminCashOperationAgents();
    return { success: true, message: 'Cash operation agents loaded', data };
  }

  @Get('admin/agents/search')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('mfs_transactions.manage')
  @ApiOperation({ summary: 'Admin: search agents by profile or saved payment account' })
  async searchAdminCashOperationAgents(@Query('search') search = '') {
    const data = await this.mfsService.searchAdminCashOperationAgents(search);
    return { success: true, message: 'Cash operation agents loaded', data };
  }

  @Get('admin/mfs/transactions/:transactionId/messages')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('mfs_transactions.manage')
  async listAdminTransactionMessages(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('transactionId', ParseIntPipe) transactionId: number,
  ) {
    const data = await this.mfsService.listTransactionMessages(actor, transactionId);
    return { success: true, data };
  }

  @Post('admin/mfs/transactions/:transactionId/messages')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('mfs_transactions.manage')
  @ApiSecurity('csrf')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('attachment', {
    limits: { fileSize: 5 * 1024 * 1024, files: 1, fieldSize: 10 * 1024, fields: 30, parts: 32 },
    fileFilter: (_request, file, callback) => {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) {
        callback(new BadRequestException('Attachment must be PNG, JPG, or WEBP.'), false);
        return;
      }
      callback(null, true);
    },
  }))
  async sendAdminTransactionMessage(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('transactionId', ParseIntPipe) transactionId: number,
    @Body() dto: CreateMfsTransactionMessageDto,
    @UploadedFile() file: UploadedMfsImage | undefined,
  ) {
    const data = await this.mfsService.sendTransactionMessage(actor, transactionId, dto, file);
    this.transactionChatGateway.publishMessage(data);
    return { success: true, message: 'Transaction message sent', data };
  }

  @Get('admin/mfs/transactions/:transactionId/messages/:messageId/attachment')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('mfs_transactions.manage')
  async getAdminTransactionMessageAttachment(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('transactionId', ParseIntPipe) transactionId: number,
    @Param('messageId', ParseIntPipe) messageId: number,
    @Query('download') download: string | undefined,
    @Res() response: Response,
  ) {
    const file = await this.mfsService.getTransactionMessageAttachment(actor, transactionId, messageId);
    const disposition = download === '1' || download === 'true' ? 'attachment' : 'inline';
    response.set({
      'Content-Type': file.mimeType,
      'Content-Length': file.buffer.length.toString(),
      'Content-Disposition': `${disposition}; filename="${file.fileName}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    response.send(file.buffer);
  }

  @Get('agent/mfs/transactions/:transactionId/messages')
  @Roles(RoleName.AGENT, RoleName.STAR)
  @RequirePermissions('mfs_transactions.view')
  async listAgentTransactionMessages(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('transactionId', ParseIntPipe) transactionId: number,
  ) {
    const data = await this.mfsService.listTransactionMessages(actor, transactionId);
    return { success: true, data };
  }

  @Post('agent/mfs/transactions/:transactionId/messages')
  @Roles(RoleName.AGENT, RoleName.STAR)
  @RequirePermissions('mfs_transactions.view')
  @ApiSecurity('csrf')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('attachment', {
    limits: { fileSize: 5 * 1024 * 1024, files: 1, fieldSize: 10 * 1024, fields: 30, parts: 32 },
    fileFilter: (_request, file, callback) => {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) {
        callback(new BadRequestException('Attachment must be PNG, JPG, or WEBP.'), false);
        return;
      }
      callback(null, true);
    },
  }))
  async sendAgentTransactionMessage(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('transactionId', ParseIntPipe) transactionId: number,
    @Body() dto: CreateMfsTransactionMessageDto,
    @UploadedFile() file: UploadedMfsImage | undefined,
  ) {
    const data = await this.mfsService.sendTransactionMessage(actor, transactionId, dto, file);
    this.transactionChatGateway.publishMessage(data);
    return { success: true, message: 'Transaction message sent', data };
  }

  @Get('agent/mfs/transactions/:transactionId/messages/:messageId/attachment')
  @Roles(RoleName.AGENT, RoleName.STAR)
  @RequirePermissions('mfs_transactions.view')
  async getAgentTransactionMessageAttachment(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('transactionId', ParseIntPipe) transactionId: number,
    @Param('messageId', ParseIntPipe) messageId: number,
    @Query('download') download: string | undefined,
    @Res() response: Response,
  ) {
    const file = await this.mfsService.getTransactionMessageAttachment(actor, transactionId, messageId);
    const disposition = download === '1' || download === 'true' ? 'attachment' : 'inline';
    response.set({
      'Content-Type': file.mimeType,
      'Content-Length': file.buffer.length.toString(),
      'Content-Disposition': `${disposition}; filename="${file.fileName}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    response.send(file.buffer);
  }

  @Post('admin/agents/:agentId/cash-out')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('mfs_transactions.manage')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Admin: perform a Tier A Cash-out for an agent' })
  async performAdminCashOut(
    @CurrentUser() user: AuthenticatedUser,
    @Param('agentId', ParseIntPipe) agentId: number,
    @Body() dto: CreateAdminCashOutDto,
    @Req() req: Request,
  ) {
    const data = await this.mfsService.performAdminCashOut(user, agentId, dto, {
      ipAddress: extractClientIp(req), userAgent: extractUserAgent(req),
    });
    return { success: true, message: 'Cash-out processed and recorded', data };
  }

  @Post('admin/agents/:agentId/cash-in')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('mfs_transactions.manage')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Admin: immediately credit an agent balance and request acknowledgement' })
  async performAdminCashIn(
    @CurrentUser() user: AuthenticatedUser,
    @Param('agentId', ParseIntPipe) agentId: number,
    @Body() dto: CreateAdminCashInDto,
    @Req() req: Request,
  ) {
    const data = await this.mfsService.performAdminCashIn(user, agentId, dto, {
      ipAddress: extractClientIp(req), userAgent: extractUserAgent(req),
    });
    return { success: true, message: 'Cash-in credited and sent to agent for acknowledgement', data };
  }

  @Get('admin/agents/:agentId/balance-cycle-history')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('mfs_transactions.manage')
  @ApiOperation({ summary: 'Admin: inspect the agent’s lifetime balance cycle' })
  async getAdminAgentBalanceCycleHistory(
    @Param('agentId', ParseIntPipe) agentId: number,
    @Query('categoryId') categoryId?: string,
    @Query('transactionType') transactionType?: MfsTransactionType,
    @Query('status') status?: MfsTransactionStatus,
    @Query('paymentMethodId') paymentMethodId?: string,
    @Query('search') search?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const data = await this.mfsService.getAdminAgentCycleHistory(agentId, {
      categoryId: categoryId ? Number(categoryId) : undefined,
      transactionType,
      status,
      paymentMethodId: paymentMethodId ? Number(paymentMethodId) : undefined,
      search,
      dateFrom,
      dateTo,
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
    });
    return { success: true, message: 'Agent balance cycle history loaded', data };
  }

  @Get('admin/mfs/channels')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('mfs_transactions.manage')
  @ApiOperation({ summary: 'Admin: list all MFS payment channels' })
  async listAdminChannels() {
    const data = await this.mfsService.listPaymentChannels(false);
    return { success: true, message: 'MFS channels loaded', data };
  }

  @Patch('admin/mfs/channels/:id')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('mfs_transactions.manage')
  @ApiOperation({ summary: 'Admin: update MFS payment channel' })
  async updateAdminChannel(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdatePaymentChannelDto,
    @Req() req: Request,
  ) {
    const data = await this.mfsService.updatePaymentChannel(
      user,
      id,
      dto,
      { ipAddress: extractClientIp(req), userAgent: extractUserAgent(req) },
    );
    return { success: true, message: 'MFS channel updated', data };
  }

  @Get('admin/mfs/settings')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('mfs_transactions.manage')
  @ApiOperation({ summary: 'Admin: list global & per-agent MFS settings' })
  async listAdminSettings() {
    const data = await this.mfsService.listSettings();
    return { success: true, message: 'MFS commission settings loaded', data };
  }

  @Put('admin/mfs/settings')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('mfs_transactions.manage')
  @ApiOperation({
    summary: 'Admin: upsert global default or agent-specific MFS rates & limits',
  })
  async upsertAdminSetting(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpsertMfsCommissionSettingDto,
    @Req() req: Request,
  ) {
    const data = await this.mfsService.upsertSetting(
      user,
      dto,
      { ipAddress: extractClientIp(req), userAgent: extractUserAgent(req) },
    );
    return { success: true, message: 'MFS commission setting saved', data };
  }

  @Get('admin/mfs/transactions')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('mfs_transactions.manage')
  @ApiOperation({ summary: 'Admin: list all agents MFS transactions with filters' })
  async listAdminTransactions(
    @Query('agentId') agentId?: string,
    @Query('categoryId') categoryId?: string,
    @Query('paymentMethodId') paymentMethodId?: string,
    @Query('channelCode') channelCode?: MfsChannelCode,
    @Query('transactionType') transactionType?: MfsTransactionType,
    @Query('status') status?: MfsTransactionStatus,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const data = await this.mfsService.listTransactions({
      agentId: agentId ? Number(agentId) : undefined,
      categoryId: categoryId ? Number(categoryId) : undefined,
      paymentMethodId: paymentMethodId ? Number(paymentMethodId) : undefined,
      channelCode,
      transactionType,
      status,
      dateFrom,
      dateTo,
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
    });
    return { success: true, message: 'All MFS transactions loaded', data };
  }

  @Post('admin/mfs/transactions/:id/verify')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('mfs_transactions.verify')
  @ApiOperation({
    summary:
      'Admin: verify MFS transaction, mark COMPLETED, and generate backend commission',
  })
  async verifyTransaction(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: VerifyMfsTransactionDto,
    @Req() req: Request,
  ) {
    const data = await this.mfsService.verifyAndCompleteTransaction(
      user,
      id,
      dto,
      { ipAddress: extractClientIp(req), userAgent: extractUserAgent(req) },
    );
    if (data.isAdminCashOperationRequest) {
      this.transactionChatGateway.publishCashOperationDecision(data);
    }
    return {
      success: true,
      message: 'Transaction verified and commission credited',
      data,
    };
  }

  @Patch('admin/mfs/transactions/:id/status')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('mfs_transactions.verify')
  @ApiOperation({
    summary:
      'Admin: update MFS transaction status (PROCESSING, FAILED, REJECTED, REVERSED, REFUNDED)',
  })
  async updateTransactionStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateMfsTransactionStatusDto,
    @Req() req: Request,
  ) {
    const data = await this.mfsService.updateTransactionStatus(
      user,
      id,
      dto,
      { ipAddress: extractClientIp(req), userAgent: extractUserAgent(req) },
    );
    return { success: true, message: 'Transaction status updated', data };
  }

  @Get('admin/mfs/commissions')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('mfs_transactions.manage')
  @ApiOperation({ summary: 'Admin: list all MFS transaction commissions' })
  async listAdminCommissions(
    @Query('agentId') agentId?: string,
    @Query('paymentMethodId') paymentMethodId?: string,
    @Query('channelCode') channelCode?: MfsChannelCode,
    @Query('transactionType') transactionType?: MfsTransactionType,
    @Query('commissionRate') commissionRate?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const data = await this.mfsService.listTransactionCommissions({
      agentId: agentId ? Number(agentId) : undefined,
      paymentMethodId: paymentMethodId ? Number(paymentMethodId) : undefined,
      channelCode,
      transactionType,
      commissionRate: commissionRate ? Number(commissionRate) : undefined,
      dateFrom,
      dateTo,
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
    });
    return { success: true, message: 'MFS commission history loaded', data };
  }

  @Get('admin/mfs/reports')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('mfs_transactions.manage')
  @ApiOperation({
    summary:
      'Admin: daily, weekly, monthly transaction reports & agent performance breakdown',
  })
  async getAdminReports(
    @Query('period') period?: 'daily' | 'weekly' | 'monthly',
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    const data = await this.mfsService.getAdminReports({
      period,
      dateFrom,
      dateTo,
    });
    return { success: true, message: 'MFS reports generated', data };
  }
}
