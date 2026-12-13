import {
  BadRequestException,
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
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiCookieAuth,
  ApiOperation,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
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
import type { TransactionMessageFile } from '../mfs-commissions/utils/mfs-attachment.util.js';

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

  @Get('withdrawals/:id/screenshot')
  @ApiOperation({ summary: 'View or download admin payout screenshot for an owned withdrawal' })
  @Roles(RoleName.AGENT, RoleName.STAR)
  async getMyWithdrawalScreenshot(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Query('download') download: string | undefined,
    @Res() response: Response,
  ) {
    const file = await this.withdrawalsService.getAdminScreenshot(actor, id);
    const disposition =
      download === '1' || download === 'true' ? 'attachment' : 'inline';
    response.set({
      'Content-Type': file.mimeType,
      'Content-Length': file.buffer.length.toString(),
      'Content-Disposition': `${disposition}; filename="${file.fileName}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    response.send(file.buffer);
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

  @Get('admin/withdrawals/:id/screenshot')
  @ApiOperation({ summary: 'View or download admin payout screenshot (ADMIN/EMPLOYEE)' })
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('withdrawals.view')
  async getAdminWithdrawalScreenshot(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Query('download') download: string | undefined,
    @Res() response: Response,
  ) {
    const file = await this.withdrawalsService.getAdminScreenshot(actor, id);
    const disposition =
      download === '1' || download === 'true' ? 'attachment' : 'inline';
    response.set({
      'Content-Type': file.mimeType,
      'Content-Length': file.buffer.length.toString(),
      'Content-Disposition': `${disposition}; filename="${file.fileName}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    response.send(file.buffer);
  }

  @Patch('admin/withdrawals/:id/approve')
  @ApiSecurity('csrf')
  @ApiConsumes('multipart/form-data', 'application/json')
  @ApiOperation({ summary: 'Approve withdrawal request with optional payout screenshot (ADMIN only)' })
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('withdrawals.approve')
  @UseInterceptors(
    FileInterceptor('screenshot', {
      limits: { fileSize: 5 * 1024 * 1024, files: 1, fieldSize: 10 * 1024, fields: 30, parts: 32 },
      fileFilter: (_req, file, callback) => {
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) {
          callback(
            new BadRequestException('Screenshot must be PNG, JPG, or WEBP.'),
            false,
          );
          return;
        }
        callback(null, true);
      },
    }),
  )
  async approve(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ProcessWithdrawalDto,
    @UploadedFile() screenshot: TransactionMessageFile | undefined,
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
      screenshot,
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
