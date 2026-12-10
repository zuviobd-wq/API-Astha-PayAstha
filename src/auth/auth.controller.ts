import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UploadedFiles,
  Res,
  UseInterceptors,
  UseGuards,
} from '@nestjs/common';
import {
  ApiConsumes,
  ApiBearerAuth,
  ApiCookieAuth,
  ApiOperation,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import {
  NidDocumentUploadInterceptor,
  type UploadedNidDocuments,
} from '../common/interceptors/nid-document-upload.interceptor.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Public } from '../common/decorators/public.decorator.js';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface.js';
import {
  extractClientIp,
  extractUserAgent,
} from '../common/utils/request-metadata.util.js';
import { User } from '../users/entities/user.entity.js';
import { AuthService } from './auth.service.js';
import {
  ChangePasswordDto,
  ForgotPasswordDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
} from './dto/auth.dto.js';
import { JwtRefreshGuard } from './guards/jwt-refresh.guard.js';
import { LocalAuthGuard } from './guards/local-auth.guard.js';
import type { ValidatedRefreshRequest } from './strategies/jwt-refresh.strategy.js';

@ApiTags('Authentication')
@Controller('api/v1/auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Get('csrf-token')
  @ApiOperation({ summary: 'Issue CSRF double-submit cookie token' })
  getCsrfToken(@Res({ passthrough: true }) res: Response) {
    const csrfToken = this.authService.issueCsrfCookie(res);
    return {
      success: true,
      message: 'CSRF token issued',
      data: { csrfToken },
    };
  }

  @Public()
  @Post('register')
  @UseInterceptors(NidDocumentUploadInterceptor)
  @ApiConsumes('application/json', 'multipart/form-data')
  @ApiOperation({ summary: 'Register a new user account and set HTTP-only cookies' })
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  async register(
    @Body() dto: RegisterDto,
    @UploadedFiles() files: UploadedNidDocuments | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const data = await this.authService.register(
      dto,
      res,
      {
        ipAddress: extractClientIp(req),
        userAgent: extractUserAgent(req),
      },
      files,
    );
    return {
      success: true,
      message: 'Registration successful. Your agent account is pending admin approval.',
      data,
    };
  }

  @Public()
  @Post('login')
  @ApiOperation({ summary: 'Authenticate with email & password and set HTTP-only cookies' })
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @UseGuards(LocalAuthGuard)
  async login(
    @Body() _dto: LoginDto,
    @Req() req: Request & { user: User },
    @Res({ passthrough: true }) res: Response,
  ) {
    const data = await this.authService.login(req.user, res, {
      ipAddress: extractClientIp(req),
      userAgent: extractUserAgent(req),
    });
    return {
      success: true,
      message: 'Login successful',
      data,
    };
  }

  @Public()
  @Post('refresh')
  @ApiOperation({ summary: 'Rotate refresh token and issue new access/refresh cookies' })
  @ApiCookieAuth('cookie')
  @ApiSecurity('csrf')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @UseGuards(JwtRefreshGuard)
  async refresh(
    @Req() req: Request & { user: ValidatedRefreshRequest },
    @Res({ passthrough: true }) res: Response,
  ) {
    const data = await this.authService.refreshTokens(req.user, res, {
      ipAddress: extractClientIp(req),
      userAgent: extractUserAgent(req),
    });
    return {
      success: true,
      message: 'Tokens refreshed successfully',
      data,
    };
  }

  @Post('logout')
  @ApiBearerAuth('bearer')
  @ApiCookieAuth('cookie')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Logout current session and clear cookies' })
  @HttpCode(HttpStatus.OK)
  async logout(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.authService.logout(user, res, {
      ipAddress: extractClientIp(req),
      userAgent: extractUserAgent(req),
    });
    return {
      success: true,
      message: 'Logged out successfully',
    };
  }

  @Post('logout-all')
  @ApiBearerAuth('bearer')
  @ApiCookieAuth('cookie')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Revoke all active sessions for current user' })
  @HttpCode(HttpStatus.OK)
  async logoutAll(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.authService.logoutAll(user, res, {
      ipAddress: extractClientIp(req),
      userAgent: extractUserAgent(req),
    });
    return {
      success: true,
      message: 'Logged out from all devices successfully',
    };
  }

  @Post('change-password')
  @ApiBearerAuth('bearer')
  @ApiCookieAuth('cookie')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Change password and revoke all active sessions' })
  @HttpCode(HttpStatus.OK)
  async changePassword(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ChangePasswordDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.authService.changePassword(
      user,
      dto.currentPassword,
      dto.newPassword,
      res,
      {
        ipAddress: extractClientIp(req),
        userAgent: extractUserAgent(req),
      },
    );
    return {
      success: true,
      message: 'Password changed successfully. Please log in again.',
    };
  }

  @Public()
  @Post('forgot-password')
  @ApiOperation({ summary: 'Request password reset token' })
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 3, ttl: 60000 } })
  async forgotPassword(@Body() dto: ForgotPasswordDto, @Req() req: Request) {
    const result = await this.authService.forgotPassword(dto.email, {
      ipAddress: extractClientIp(req),
      userAgent: extractUserAgent(req),
    });
    return {
      success: true,
      message: result.message,
    };
  }

  @Public()
  @Post('reset-password')
  @ApiOperation({ summary: 'Reset password using valid reset token' })
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  async resetPassword(@Body() dto: ResetPasswordDto, @Req() req: Request) {
    await this.authService.resetPassword(dto.token, dto.newPassword, {
      ipAddress: extractClientIp(req),
      userAgent: extractUserAgent(req),
    });
    return {
      success: true,
      message: 'Password has been reset successfully',
    };
  }
}
