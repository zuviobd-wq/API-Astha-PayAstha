import path from 'node:path';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { createObserveModule } from '@nestjs/observe';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { normalizePostgresUrl } from './database/normalize-postgres-url.js';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { AboutModule } from './about/about.module.js';
import { AuditLogsModule } from './audit-logs/audit-logs.module.js';
import { AuditRequestInterceptor } from './audit-logs/audit-request.interceptor.js';
import { AgentPaymentAccountsModule } from './agent-payment-accounts/agent-payment-accounts.module.js';
import { AuthModule } from './auth/auth.module.js';
import { ContactInquiriesModule } from './contact-inquiries/contact-inquiries.module.js';
import { CommissionsModule } from './commissions/commissions.module.js';
import { GlobalHttpExceptionFilter } from './common/filters/http-exception.filter.js';
import { CsrfGuard } from './common/guards/csrf.guard.js';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard.js';
import { ProxyThrottlerGuard } from './common/guards/proxy-throttler.guard.js';
import { DashboardModule } from './dashboard/dashboard.module.js';
import { InvestmentPlansModule } from './investment-plans/investment-plans.module.js';
import { MfsCommissionsModule } from './mfs-commissions/mfs-commissions.module.js';
import { PaymentMethodsModule } from './payment-methods/payment-methods.module.js';
import { PermissionsModule } from './permissions/permissions.module.js';
import { RedisCacheModule } from './redis/redis-cache.module.js';
import { SessionsModule } from './sessions/sessions.module.js';
import { UsersModule } from './users/users.module.js';
import { WithdrawalsModule } from './withdrawals/withdrawals.module.js';
import { SecurityDepositsModule } from './security-deposits/security-deposits.module.js';
import { ReferralsModule } from './referrals/referrals.module.js';
import { HealthController } from './health/health.controller.js';
import { RedisThrottlerStorage } from './throttling/redis-throttler-storage.js';
import { AppThrottlingModule } from './throttling/throttling.module.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env.local', '.env'],
    }),
    ScheduleModule.forRoot(),
    AppThrottlingModule,
    ThrottlerModule.forRootAsync({
      imports: [AppThrottlingModule],
      inject: [RedisThrottlerStorage],
      useFactory: (storage: RedisThrottlerStorage) => ({
        throttlers: [{ ttl: 60000, limit: 100 }],
        storage,
      }),
    }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        url: normalizePostgresUrl(config.get<string>('DATABASE_URL')),
        autoLoadEntities: true,
        synchronize: false,
        ssl:
          config.get<string>('DATABASE_SSL') === 'true'
            ? { rejectUnauthorized: true }
            : false,
        extra: {
          max: Number(config.get<string>('DATABASE_POOL_MAX', '20')),
          idleTimeoutMillis: 30000,
          connectionTimeoutMillis: 10000,
          query_timeout: Number(
            config.get<string>('DATABASE_QUERY_TIMEOUT_MS', '30000'),
          ),
          keepAlive: true,
        },
        migrations: [path.join(import.meta.dirname, 'database/migrations/*.js')],
        // Keep migrations out of the web process startup path. Production
        // deployments run them with `migration:run:prod` before serving traffic.
        migrationsRun:
          config.get<string>('DATABASE_MIGRATIONS_RUN') === 'true',
      }),
    }),
    RedisCacheModule,
    AuthModule,
    CommissionsModule,
    UsersModule,
    PermissionsModule,
    SessionsModule,
    AuditLogsModule,
    AgentPaymentAccountsModule,
    DashboardModule,
    InvestmentPlansModule,
    MfsCommissionsModule,
    PaymentMethodsModule,
    ContactInquiriesModule,
    WithdrawalsModule,
    SecurityDepositsModule,
    ReferralsModule,
    AboutModule,
    // Distributed tracing, auto-correlated logs, request/job metrics, error
    // telemetry, alarms, and more — out of the box. Sign up at https://observe.nestjs.com,
    // then run `npx @nestjs/observe link` to write your key pair into .env.
    ObserveModule.forRoot({
      appKey: process.env.OBSERVE_APP_KEY ?? 'YOUR_APP_KEY',
      appSecret: process.env.OBSERVE_APP_SECRET ?? 'YOUR_APP_SECRET',
      serviceId: 'asthapay-api',
    }),
  ],
  controllers: [AppController, HealthController],
  providers: [
    AppService,
    {
      provide: APP_GUARD,
      useClass: ProxyThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: CsrfGuard,
    },
    {
      provide: APP_FILTER,
      useClass: GlobalHttpExceptionFilter,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: AuditRequestInterceptor,
    },
  ],
})
export class AppModule {}
