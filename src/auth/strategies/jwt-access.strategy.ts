import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { InjectRepository } from '@nestjs/typeorm';
import type { Request } from 'express';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { IsNull, Repository } from 'typeorm';
import { UserStatus } from '../../common/enums/user-status.enum.js';
import type {
  AuthenticatedUser,
  JwtAccessPayload,
} from '../../common/interfaces/authenticated-user.interface.js';
import { PermissionsService } from '../../permissions/permissions.service.js';
import { SessionsService } from '../../sessions/sessions.service.js';
import { getJwtSecret } from '../../common/utils/jwt-secret.util.js';
import { User } from '../../users/entities/user.entity.js';

function extractAccessToken(req: Request): string | null {
  const cookies = (req.cookies ?? {}) as Record<string, string | undefined>;
  if (cookies['access_token']) {
    return cookies['access_token'];
  }
  return ExtractJwt.fromAuthHeaderAsBearerToken()(req);
}

@Injectable()
export class JwtAccessStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(
    configService: ConfigService,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly permissionsService: PermissionsService,
    private readonly sessionsService: SessionsService,
  ) {
    const secret = getJwtSecret(configService, 'JWT_ACCESS_SECRET');
    super({
      jwtFromRequest: extractAccessToken,
      ignoreExpiration: false,
      secretOrKey: secret,
      algorithms: ['HS256'],
    });
  }

  async validate(payload: JwtAccessPayload): Promise<AuthenticatedUser> {
    if (!payload?.sub || !payload?.sid || payload.type !== 'access') {
      throw new UnauthorizedException('Invalid access token');
    }

    const sessionActive = await this.sessionsService.isSessionActive(
      payload.sid,
    );
    if (!sessionActive) {
      throw new UnauthorizedException('Session has been revoked or expired');
    }

    const user = await this.userRepo.findOne({
      where: { id: payload.sub, deletedAt: IsNull() },
      relations: ['role'],
    });

    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException('Account is inactive or unavailable');
    }

    // Load fresh effective permissions so permission revocation takes effect immediately
    const permissions = await this.permissionsService.getEffectivePermissionKeys(
      user.id,
      user.roleId,
      user.role.name,
    );

    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      roleId: user.roleId,
      roleName: user.role.name,
      status: user.status,
      sessionId: payload.sid,
      permissions,
    };
  }
}
