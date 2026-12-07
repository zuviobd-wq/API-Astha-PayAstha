import { RoleName } from '../enums/role-name.enum.js';
import { UserStatus } from '../enums/user-status.enum.js';

export interface AuthenticatedUser {
  id: number;
  email: string;
  fullName: string;
  roleId: number;
  roleName: RoleName | string;
  status: UserStatus;
  sessionId: string;
  permissions: string[];
}

export interface JwtAccessPayload {
  sub: number;
  sid: string;
  type: 'access';
}

export interface JwtRefreshPayload {
  sub: number;
  sid: string;
  jti: string;
  type: 'refresh';
}
