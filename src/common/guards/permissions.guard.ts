import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { PERMISSIONS_KEY } from '../decorators/permissions.decorator.js';
import { RoleName } from '../enums/role-name.enum.js';
import type { AuthenticatedUser } from '../interfaces/authenticated-user.interface.js';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredPermissions = this.reflector.getAllAndOverride<string[]>(
      PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!requiredPermissions || requiredPermissions.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request & { user?: AuthenticatedUser }>();
    const user = request.user;
    if (!user) {
      throw new ForbiddenException('Access denied');
    }

    // ADMIN has unrestricted access across all modules and permissions
    if (user.roleName === RoleName.ADMIN) {
      return true;
    }

    const userPermissions = new Set(user.permissions ?? []);
    const hasAll = requiredPermissions.every((perm) => userPermissions.has(perm));
    if (!hasAll) {
      throw new ForbiddenException(
        'You do not have the required permission to perform this action',
      );
    }

    return true;
  }
}
