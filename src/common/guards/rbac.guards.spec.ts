import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { RoleName } from '../enums/role-name.enum.js';
import { UserStatus } from '../enums/user-status.enum.js';
import { CsrfGuard } from './csrf.guard.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';
import { PermissionsGuard } from './permissions.guard.js';
import { RolesGuard } from './roles.guard.js';

function createMockContext(request: Record<string, unknown>): ExecutionContext {
  return {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as unknown as ExecutionContext;
}

describe('RBAC and Security Guards', () => {
  describe('PermissionsGuard', () => {
    it('allows ADMIN unrestricted access regardless of required permissions', () => {
      const reflector = {
        getAllAndOverride: vi.fn().mockReturnValue(['settings.update', 'donations.delete']),
      } as unknown as Reflector;
      const guard = new PermissionsGuard(reflector);
      const ctx = createMockContext({
        user: {
          id: 'u1',
          roleName: RoleName.ADMIN,
          permissions: [],
        },
      });

      expect(guard.canActivate(ctx)).toBe(true);
    });

    it('allows EMPLOYEE when they possess all required permissions', () => {
      const reflector = {
        getAllAndOverride: vi.fn().mockReturnValue(['donations.view']),
      } as unknown as Reflector;
      const guard = new PermissionsGuard(reflector);
      const ctx = createMockContext({
        user: {
          id: 'u2',
          roleName: RoleName.EMPLOYEE,
          permissions: ['dashboard.view', 'donations.view'],
        },
      });

      expect(guard.canActivate(ctx)).toBe(true);
    });

    it('throws ForbiddenException (403) when EMPLOYEE lacks required permission', () => {
      const reflector = {
        getAllAndOverride: vi.fn().mockReturnValue(['donations.create']),
      } as unknown as Reflector;
      const guard = new PermissionsGuard(reflector);
      const ctx = createMockContext({
        user: {
          id: 'u2',
          roleName: RoleName.EMPLOYEE,
          permissions: ['dashboard.view', 'donations.view'],
        },
      });

      expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
    });
  });

  describe('RolesGuard', () => {
    it('throws ForbiddenException when user role is not in allowed roles', () => {
      const reflector = {
        getAllAndOverride: vi.fn().mockReturnValue([RoleName.ADMIN]),
      } as unknown as Reflector;
      const guard = new RolesGuard(reflector);
      const ctx = createMockContext({
        user: { id: 'u3', roleName: RoleName.AGENT },
      });

      expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
    });
  });

  describe('JwtAuthGuard', () => {
    it('throws UnauthorizedException (401) when user is missing', () => {
      const reflector = new Reflector();
      const guard = new JwtAuthGuard(reflector);

      expect(() => guard.handleRequest(null, null)).toThrow(
        UnauthorizedException,
      );
    });
  });

  describe('CsrfGuard', () => {
    const configService = {
      get: vi.fn().mockReturnValue('http://localhost:3001'),
    } as unknown as ConfigService;

    it('rejects cookie-authenticated POST without matching x-csrf-token', () => {
      const reflector = {
        getAllAndOverride: vi.fn().mockReturnValue(false),
      } as unknown as Reflector;
      const guard = new CsrfGuard(reflector, configService);
      const ctx = createMockContext({
        method: 'POST',
        path: '/api/v1/users',
        headers: { origin: 'http://localhost:3001' },
        cookies: { access_token: 'jwt', csrf_token: 'abc123' },
      });

      expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
    });

    it('allows cookie-authenticated POST when x-csrf-token matches csrf_token cookie', () => {
      const reflector = {
        getAllAndOverride: vi.fn().mockReturnValue(false),
      } as unknown as Reflector;
      const guard = new CsrfGuard(reflector, configService);
      const ctx = createMockContext({
        method: 'POST',
        path: '/api/v1/users',
        headers: {
          origin: 'http://localhost:3001',
          'x-csrf-token': 'abc123',
        },
        cookies: { access_token: 'jwt', csrf_token: 'abc123' },
      });

      expect(guard.canActivate(ctx)).toBe(true);
    });

    it('allows Bearer-authenticated requests without CSRF cookies', () => {
      const reflector = {
        getAllAndOverride: vi.fn().mockReturnValue(false),
      } as unknown as Reflector;
      const guard = new CsrfGuard(reflector, configService);
      const ctx = createMockContext({
        method: 'POST',
        path: '/api/v1/users',
        headers: { authorization: 'Bearer some-token' },
        cookies: {},
      });

      expect(guard.canActivate(ctx)).toBe(true);
    });
  });

  it('keeps UserStatus enum values consistent', () => {
    expect(UserStatus.ACTIVE).toBe('ACTIVE');
    expect(UserStatus.INACTIVE).toBe('INACTIVE');
    expect(UserStatus.SUSPENDED).toBe('SUSPENDED');
  });
});
