import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import type { Request } from 'express';
import { Strategy } from 'passport-jwt';
import type { JwtRefreshPayload } from '../../common/interfaces/authenticated-user.interface.js';
import { getJwtSecret } from '../../common/utils/jwt-secret.util.js';

export interface ValidatedRefreshRequest {
  payload: JwtRefreshPayload;
  rawRefreshToken: string;
}

function extractRefreshToken(req: Request): string | null {
  const cookies = (req.cookies ?? {}) as Record<string, string | undefined>;
  if (cookies['refresh_token']) {
    return cookies['refresh_token'];
  }
  const body = req.body as Record<string, unknown> | undefined;
  if (body && typeof body.refreshToken === 'string') {
    return body.refreshToken;
  }
  return null;
}

@Injectable()
export class JwtRefreshStrategy extends PassportStrategy(
  Strategy,
  'jwt-refresh',
) {
  constructor(configService: ConfigService) {
    const secret = getJwtSecret(configService, 'JWT_REFRESH_SECRET');
    super({
      jwtFromRequest: extractRefreshToken,
      ignoreExpiration: false,
      secretOrKey: secret,
      algorithms: ['HS256'],
      passReqToCallback: true,
    });
  }

  validate(
    req: Request,
    payload: JwtRefreshPayload,
  ): ValidatedRefreshRequest {
    const rawRefreshToken = extractRefreshToken(req);
    if (
      !rawRefreshToken ||
      !payload?.sub ||
      !payload?.sid ||
      payload.type !== 'refresh'
    ) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    return { payload, rawRefreshToken };
  }
}
