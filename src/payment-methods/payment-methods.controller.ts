import {
  Body,
  Controller,
  Delete,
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
import { Public } from '../common/decorators/public.decorator.js';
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
import {
  CreatePaymentMethodDto,
  UpdatePaymentMethodDto,
} from './dto/payment-method.dto.js';
import { PaymentMethodsService } from './payment-methods.service.js';

@ApiTags('Payment Methods')
@ApiBearerAuth('bearer')
@ApiCookieAuth('cookie')
@Controller('api/v1')
@UseGuards(RolesGuard, PermissionsGuard)
export class PaymentMethodsController {
  constructor(
    private readonly paymentMethodsService: PaymentMethodsService,
  ) {}

  @Get('public/payment-methods')
  @Public()
  @ApiOperation({ summary: 'List active payment methods and logos for public homepage' })
  async listPublic() {
    const methods = await this.paymentMethodsService.findAll(false);
    const data = methods.map((m) => ({
      id: m.id,
      methodName: m.methodName,
      accountType: m.accountType,
      bankName: m.bankName,
      logoImageUrl: m.logoImageUrl ?? m.qrCodeUrl ?? null,
    }));
    return {
      success: true,
      message: 'Public payment methods retrieved successfully',
      data,
    };
  }

  @Get('payment-methods')
  @ApiOperation({ summary: 'List active payment methods (or all for ADMIN)' })
  @RequirePermissions('payment_methods.view')
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @Query('includeInactive') includeInactive?: string,
  ) {
    const showInactive =
      (user.roleName === RoleName.ADMIN ||
        (user.roleName === RoleName.EMPLOYEE &&
          user.permissions.includes('payment_methods.view'))) &&
      includeInactive === 'true';
    const data = await this.paymentMethodsService.findAll(showInactive);
    return {
      success: true,
      message: 'Payment methods retrieved successfully',
      data,
    };
  }

  @Post('admin/payment-methods')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Create payment method (ADMIN only)' })
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('payment_methods.create')
  async create(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: CreatePaymentMethodDto,
    @Req() req: Request,
  ) {
    const data = await this.paymentMethodsService.create(actor, dto, {
      ipAddress: extractClientIp(req),
      userAgent: extractUserAgent(req),
    });
    return {
      success: true,
      message: 'Payment method created successfully',
      data,
    };
  }

  @Patch('admin/payment-methods/:id')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Update payment method (ADMIN only)' })
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('payment_methods.update')
  async update(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdatePaymentMethodDto,
    @Req() req: Request,
  ) {
    const data = await this.paymentMethodsService.update(actor, id, dto, {
      ipAddress: extractClientIp(req),
      userAgent: extractUserAgent(req),
    });
    return {
      success: true,
      message: 'Payment method updated successfully',
      data,
    };
  }

  @Delete('admin/payment-methods/:id')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Delete payment method (ADMIN only)' })
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('payment_methods.delete')
  async remove(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
  ) {
    const data = await this.paymentMethodsService.remove(actor, id, {
      ipAddress: extractClientIp(req),
      userAgent: extractUserAgent(req),
    });
    return {
      success: true,
      message: 'Payment method deleted successfully',
      data,
    };
  }
}
