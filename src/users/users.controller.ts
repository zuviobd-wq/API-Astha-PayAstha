import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  ParseEnumPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UploadedFiles,
  UseInterceptors,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCookieAuth,
  ApiConsumes,
  ApiOperation,
  ApiProduces,
  ApiQuery,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { RequirePermissions } from '../common/decorators/permissions.decorator.js';
import { RoleName } from '../common/enums/role-name.enum.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import {
  NidDocumentUploadInterceptor,
  NidDocumentSide,
  type UploadedNidDocuments,
} from '../common/interceptors/nid-document-upload.interceptor.js';
import { UserStatus } from '../common/enums/user-status.enum.js';
import { PermissionsGuard } from '../common/guards/permissions.guard.js';
import { RolesGuard } from '../common/guards/roles.guard.js';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface.js';
import {
  extractClientIp,
  extractUserAgent,
} from '../common/utils/request-metadata.util.js';
import { SessionsService } from '../sessions/sessions.service.js';
import { CreateUserDto } from './dto/create-user.dto.js';
import {
  UpdateMyProfileDto,
  UpdateUserDto,
  UpdateUserStatusDto,
} from './dto/update-user.dto.js';
import { UsersService } from './users.service.js';

@ApiTags('Users & Profile')
@ApiBearerAuth('bearer')
@ApiCookieAuth('cookie')
@Controller('api/v1/users')
@UseGuards(RolesGuard, PermissionsGuard)
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly sessionsService: SessionsService,
  ) {}

  @Get('me')
  @ApiOperation({ summary: 'Get authenticated user complete profile and metadata' })
  async getProfile(@CurrentUser() user: AuthenticatedUser) {
    const data = await this.usersService.getMe(user.id);
    return {
      success: true,
      message: 'Profile retrieved successfully',
      data,
    };
  }

  @Patch('me')
  @UseInterceptors(NidDocumentUploadInterceptor)
  @ApiConsumes('application/json', 'multipart/form-data')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Update authenticated user own profile (including NID images)' })
  async updateMyProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateMyProfileDto,
    @UploadedFiles() files: UploadedNidDocuments | undefined,
    @Req() req: Request,
  ) {
    const data = await this.usersService.updateMyProfile(
      user,
      dto,
      {
        ipAddress: extractClientIp(req),
        userAgent: extractUserAgent(req),
      },
      files,
    );
    return {
      success: true,
      message: 'Profile updated successfully',
      data,
    };
  }

  @Get('me/nid-documents/:side')
  @ApiProduces('image/jpeg', 'image/png', 'image/webp')
  @ApiOperation({ summary: 'Get authenticated user own NID image' })
  async getMyNidDocument(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('side', new ParseEnumPipe(NidDocumentSide)) side: NidDocumentSide,
    @Res() res: Response,
  ) {
    const image = await this.usersService.getMyNidDocument(actor.id, side);
    const extension =
      image.mimeType === 'image/png'
        ? 'png'
        : image.mimeType === 'image/webp'
          ? 'webp'
          : 'jpg';
    res.set({
      'Content-Type': image.mimeType,
      'Content-Length': image.buffer.length.toString(),
      'Content-Disposition': `inline; filename="nid-${side}.${extension}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    res.send(image.buffer);
  }

  @Get('me/permissions')
  @ApiOperation({ summary: 'Get effective permissions for authenticated user' })
  async getMyPermissions(@CurrentUser() user: AuthenticatedUser) {
    return {
      success: true,
      message: 'Effective permissions retrieved successfully',
      data: {
        role: user.roleName,
        permissions: user.permissions,
      },
    };
  }

  @Get('me/sessions')
  @ApiOperation({ summary: 'List active sessions for authenticated user' })
  async getMySessions(@CurrentUser() user: AuthenticatedUser) {
    const sessions = await this.sessionsService.getUserActiveSessions(user.id);
    return {
      success: true,
      message: 'Active sessions retrieved successfully',
      data: sessions.map((session) => ({
        ...session,
        isCurrent: session.sessionId === user.sessionId,
      })),
    };
  }

  @Delete('me/sessions/:sessionId')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Revoke a specific active session' })
  async revokeMySession(
    @CurrentUser() user: AuthenticatedUser,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
  ) {
    await this.sessionsService.revokeUserSession(user.id, sessionId);
    return {
      success: true,
      message: 'Session revoked successfully',
    };
  }

  @Post()
  @UseInterceptors(NidDocumentUploadInterceptor)
  @ApiConsumes('application/json', 'multipart/form-data')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Create a new user (ADMIN or authorized AGENT)' })
  @RequirePermissions('employees.create')
  async createUser(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: CreateUserDto,
    @UploadedFiles() files: UploadedNidDocuments | undefined,
    @Req() req: Request,
  ) {
    const data = await this.usersService.createUser(
      actor,
      dto,
      {
        ipAddress: extractClientIp(req),
        userAgent: extractUserAgent(req),
      },
      files,
    );
    return {
      success: true,
      message: 'User created successfully',
      data,
    };
  }

  @Get()
  @ApiOperation({ summary: 'List users within authorized scope' })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'role', required: false, enum: RoleName })
  @ApiQuery({ name: 'status', required: false, enum: UserStatus })
  async listUsers(
    @CurrentUser() actor: AuthenticatedUser,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('role') role?: RoleName,
    @Query('status') status?: UserStatus,
  ) {
    const data = await this.usersService.findAll(actor, {
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 20,
      role,
      status,
    });
    return {
      success: true,
      message: 'Users retrieved successfully',
      data,
    };
  }

  @Get(':id/nid-documents/:side')
  @Roles(RoleName.ADMIN, RoleName.EMPLOYEE)
  @RequirePermissions('users.view')
  @ApiProduces('image/jpeg', 'image/png', 'image/webp')
  @ApiOperation({ summary: 'Get an agent NID image (ADMIN only)' })
  async getNidDocument(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Param('side', new ParseEnumPipe(NidDocumentSide)) side: NidDocumentSide,
    @Res() res: Response,
  ) {
    const image = await this.usersService.getNidDocument(actor, id, side);
    const extension =
      image.mimeType === 'image/png'
        ? 'png'
        : image.mimeType === 'image/webp'
          ? 'webp'
          : 'jpg';
    res.set({
      'Content-Type': image.mimeType,
      'Content-Length': image.buffer.length.toString(),
      'Content-Disposition': `inline; filename="nid-${side}.${extension}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    res.send(image.buffer);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get user details by serial ID' })
  async getUserById(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
  ) {
    const data = await this.usersService.findById(actor, id);
    return {
      success: true,
      message: 'User retrieved successfully',
      data,
    };
  }

  @Patch(':id')
  @UseInterceptors(NidDocumentUploadInterceptor)
  @ApiConsumes('application/json', 'multipart/form-data')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Update user details' })
  async updateUser(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateUserDto,
    @UploadedFiles() files: UploadedNidDocuments | undefined,
    @Req() req: Request,
  ) {
    const data = await this.usersService.updateUser(
      actor,
      id,
      dto,
      {
        ipAddress: extractClientIp(req),
        userAgent: extractUserAgent(req),
      },
      files,
    );
    return {
      success: true,
      message: 'User updated successfully',
      data,
    };
  }

  @Patch(':id/status')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Update user account status (ACTIVE/INACTIVE/SUSPENDED)' })
  async updateUserStatus(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateUserStatusDto,
    @Req() req: Request,
  ) {
    const data = await this.usersService.updateUserStatus(
      actor,
      id,
      dto.status,
      {
        ipAddress: extractClientIp(req),
        userAgent: extractUserAgent(req),
      },
    );
    return {
      success: true,
      message: 'User status updated successfully',
      data,
    };
  }

  @Delete(':id')
  @ApiSecurity('csrf')
  @ApiOperation({ summary: 'Soft-delete user account' })
  async deleteUser(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
  ) {
    const data = await this.usersService.softDeleteUser(actor, id, {
      ipAddress: extractClientIp(req),
      userAgent: extractUserAgent(req),
    });
    return {
      success: true,
      message: 'User deleted successfully',
      data,
    };
  }
}
