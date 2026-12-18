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
import type { Request } from 'express';
import {
  ApiBearerAuth,
  ApiCookieAuth,
  ApiOperation,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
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
  AdminReferralLeaderboardQueryDto,
  AdminReferralTreeQueryDto,
  AdminReferralWithdrawalsQueryDto,
  CreateReferralWithdrawalDto,
  PaginationQueryDto,
  PayReferralWithdrawalDto,
  ReferralBonusHistoryQueryDto,
  RejectReferralWithdrawalDto,
  UpdateReferralWithdrawalScheduleDto,
} from './dto/referral.dto.js';
import { ReferralWithdrawalsService } from './referral-withdrawals.service.js';
import { ReferralsService } from './referrals.service.js';

@ApiTags('Referrals')
@ApiBearerAuth('bearer')
@ApiCookieAuth('cookie')
@Controller('api/v1/referrals')
@UseGuards(RolesGuard, PermissionsGuard)
export class ReferralsController {
  constructor(
    private readonly referralsService: ReferralsService,
    private readonly withdrawalsService: ReferralWithdrawalsService,
  ) {}

  @Public()
  @Get('public/leaderboard')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @ApiOperation({ summary: 'Public anonymized referral stats and top earners by Agent ID' })
  async publicLeaderboard(@Query() query: PaginationQueryDto) {
    const data = await this.referralsService.getPublicReferralSummary(
      query.page,
      query.limit,
    );
    return { success: true, data };
  }

  @Public()
  @Get('validate/:code')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @ApiOperation({ summary: 'Validate a referral code for agent registration' })
  async validateCode(@Param('code') code: string) {
    const data = await this.referralsService.validateReferralCode(code);
    return { success: true, data };
  }

  @Get('me/financial-summary')
  @Roles(RoleName.AGENT, RoleName.STAR)
  @ApiOperation({ summary: 'Get authenticated agent scoped commission and referral financial summary' })
  async myFinancialSummary(@CurrentUser() user: AuthenticatedUser) {
    const data = await this.referralsService.getAgentFinancialSummary(user.id);
    return { success: true, data };
  }

  @Get('me/overview')
  @Roles(RoleName.AGENT, RoleName.STAR)
  @ApiOperation({ summary: 'Get authenticated agent referral overview, code, and link' })
  async myOverview(@CurrentUser() user: AuthenticatedUser) {
    const data = await this.referralsService.getAgentOverview(user.id);
    return { success: true, data };
  }

  @Get('me/direct')
  @Roles(RoleName.AGENT, RoleName.STAR)
  @ApiOperation({ summary: 'Get authenticated agent direct referrals' })
  async myDirectReferrals(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: PaginationQueryDto,
  ) {
    const data = await this.referralsService.getDirectReferrals(
      user.id,
      query.page,
      query.limit,
      query.search,
    );
    return { success: true, data };
  }

  @Get('me/second-level')
  @Roles(RoleName.AGENT, RoleName.STAR)
  @ApiOperation({ summary: 'Get authenticated agent second-level referrals' })
  async mySecondLevelReferrals(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: PaginationQueryDto,
  ) {
    const data = await this.referralsService.getSecondLevelReferrals(
      user.id,
      query.page,
      query.limit,
      query.search,
    );
    return { success: true, data };
  }

  @Get('me/history')
  @Roles(RoleName.AGENT, RoleName.STAR)
  @ApiOperation({ summary: 'Get authenticated agent referral bonus history' })
  async myBonusHistory(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ReferralBonusHistoryQueryDto,
  ) {
    const data = await this.referralsService.getBonusHistory(user.id, query);
    return { success: true, data };
  }

  @Get('me/wallet')
  @Roles(RoleName.AGENT, RoleName.STAR)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Get authenticated agent referral wallet and eligible payout accounts' })
  async myWallet(@CurrentUser() user: AuthenticatedUser) {
    const data = await this.withdrawalsService.getAgentWallet(user.id);
    return { success: true, data };
  }

  @Get('me/withdrawals/window')
  @Header('Cache-Control', 'no-store')
  @Roles(RoleName.AGENT, RoleName.STAR, RoleName.ADMIN, RoleName.EMPLOYEE)
  @ApiOperation({ summary: 'Check if weekly referral bonus withdrawal 24-hour window is open' })
  async myWithdrawalWindow() {
    const data = await this.withdrawalsService.getWithdrawalWindowStatus();
    return {
      success: true,
      message: 'Referral withdrawal window status retrieved',
      data,
    };
  }

  @Post('me/withdrawals')
  @Roles(RoleName.AGENT, RoleName.STAR)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Create a referral bonus withdrawal request' })
  async createWithdrawal(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateReferralWithdrawalDto,
  ) {
    const data = await this.withdrawalsService.createWithdrawal(user.id, dto);
    return {
      success: true,
      message: 'Referral withdrawal request submitted',
      data,
    };
  }

  @Get('me/withdrawals')
  @Roles(RoleName.AGENT, RoleName.STAR)
  @ApiOperation({ summary: 'List authenticated agent referral withdrawal history' })
  async myWithdrawals(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: PaginationQueryDto,
  ) {
    const data = await this.withdrawalsService.listAgentWithdrawals(
      user.id,
      query.page,
      query.limit,
      query.search,
    );
    return { success: true, data };
  }

  @Get('leaderboard')
  @Roles(RoleName.AGENT, RoleName.STAR, RoleName.ADMIN)
  @ApiOperation({ summary: 'Get top referral bonus earners leaderboard' })
  async leaderboard(@Query() query: PaginationQueryDto) {
    const data = await this.referralsService.getPublicLeaderboard(
      query.page,
      query.limit,
      query.search,
    );
    return { success: true, data };
  }

  @Get('company-stats')
  @Roles(RoleName.AGENT, RoleName.STAR, RoleName.ADMIN)
  @ApiOperation({ summary: 'Get company-wide referral bonus statistics' })
  async companyStats() {
    const data = await this.referralsService.getCompanyStats();
    return { success: true, data };
  }

  @Get('admin/overview')
  @Roles(RoleName.ADMIN)
  @ApiOperation({ summary: 'Admin referral system overview metrics' })
  async adminOverview() {
    const data = await this.referralsService.getAdminOverview();
    return { success: true, data };
  }

  @Get('admin/leaderboard')
  @Roles(RoleName.ADMIN)
  @ApiOperation({ summary: 'Admin referral agent leaderboard with search and sort' })
  async adminLeaderboard(@Query() query: AdminReferralLeaderboardQueryDto) {
    const data = await this.referralsService.getAdminLeaderboard(query);
    return { success: true, data };
  }

  @Get('admin/tree')
  @Roles(RoleName.ADMIN)
  @ApiOperation({ summary: 'Admin referral tree viewer with depth limit' })
  async adminTree(@Query() query: AdminReferralTreeQueryDto) {
    const data = await this.referralsService.getAdminTree(query);
    return { success: true, data };
  }

  @Get('admin/rewards')
  @Roles(RoleName.ADMIN)
  @ApiOperation({ summary: 'Admin referral reward history' })
  async adminRewards(
    @Query() query: ReferralBonusHistoryQueryDto & { search?: string },
  ) {
    const data = await this.referralsService.getAdminRewardHistory(query);
    return { success: true, data };
  }

  @Get('admin/withdrawals/schedule')
  @Header('Cache-Control', 'no-store')
  @Roles(RoleName.ADMIN)
  @ApiOperation({ summary: 'Admin get configured weekly referral withdrawal day' })
  async adminGetWithdrawalSchedule() {
    const data = await this.withdrawalsService.getWithdrawalSchedule();
    return {
      success: true,
      message: 'Referral withdrawal schedule retrieved',
      data,
    };
  }

  @Patch('admin/withdrawals/schedule')
  @Roles(RoleName.ADMIN)
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Admin update weekly referral withdrawal day (24-hour Asia/Dhaka window)' })
  async adminUpdateWithdrawalSchedule(
    @CurrentUser() admin: AuthenticatedUser,
    @Body() dto: UpdateReferralWithdrawalScheduleDto,
    @Req() req: Request,
  ) {
    const data = await this.withdrawalsService.updateWithdrawalSchedule(
      admin.id,
      dto.withdrawalDayIndex,
      {
        ipAddress: extractClientIp(req) ?? undefined,
        userAgent: extractUserAgent(req) ?? undefined,
      },
    );
    return {
      success: true,
      message: `Weekly referral withdrawal day updated to ${data.withdrawalDay}`,
      data,
    };
  }

  @Get('admin/withdrawals')
  @Roles(RoleName.ADMIN)
  @ApiOperation({ summary: 'Admin list referral withdrawal requests' })
  async adminWithdrawals(@Query() query: AdminReferralWithdrawalsQueryDto) {
    const data = await this.withdrawalsService.listAdminWithdrawals(query);
    return { success: true, data };
  }

  @Post('admin/withdrawals/:id/pay')
  @Roles(RoleName.ADMIN)
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Admin mark referral withdrawal as PAID' })
  async adminPayWithdrawal(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: PayReferralWithdrawalDto,
  ) {
    const data = await this.withdrawalsService.payWithdrawal(admin.id, id, dto);
    return {
      success: true,
      message: 'Referral withdrawal marked as PAID',
      data,
    };
  }

  @Post('admin/withdrawals/:id/reject')
  @Roles(RoleName.ADMIN)
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Admin reject referral withdrawal and refund wallet' })
  async adminRejectWithdrawal(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: RejectReferralWithdrawalDto,
  ) {
    const data = await this.withdrawalsService.rejectWithdrawal(
      admin.id,
      id,
      dto.reason,
    );
    return {
      success: true,
      message: 'Referral withdrawal rejected and funds returned',
      data,
    };
  }

  @Get('admin/ledger')
  @Roles(RoleName.ADMIN)
  @ApiOperation({ summary: 'Admin referral wallet audit ledger' })
  async adminLedger(
    @Query() query: PaginationQueryDto & { search?: string },
  ) {
    const data = await this.withdrawalsService.getAdminAuditLedger(
      query.page,
      query.limit,
      query.search,
    );
    return { success: true, data };
  }
}
