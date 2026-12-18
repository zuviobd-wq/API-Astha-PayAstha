import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLogsModule } from '../audit-logs/audit-logs.module.js';
import { PermissionsModule } from '../permissions/permissions.module.js';
import { Permission } from '../permissions/entities/permission.entity.js';
import { UserPermission } from '../permissions/entities/user-permission.entity.js';
import { Role } from '../roles/entities/role.entity.js';
import { SessionsModule } from '../sessions/sessions.module.js';
import { ReferralsModule } from '../referrals/referrals.module.js';
import { User } from '../users/entities/user.entity.js';
import { InvestmentPlan } from '../investment-plans/entities/investment-plan.entity.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { PasswordResetToken } from './entities/password-reset-token.entity.js';
import { JwtAccessStrategy } from './strategies/jwt-access.strategy.js';
import { JwtRefreshStrategy } from './strategies/jwt-refresh.strategy.js';
import { LocalStrategy } from './strategies/local.strategy.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      User,
      InvestmentPlan,
      Role,
      Permission,
      UserPermission,
      PasswordResetToken,
    ]),
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.register({}),
    PermissionsModule,
    SessionsModule,
    AuditLogsModule,
    ReferralsModule,
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    LocalStrategy,
    JwtAccessStrategy,
    JwtRefreshStrategy,
  ],
  exports: [AuthService, JwtModule, JwtAccessStrategy],
})
export class AuthModule {}
