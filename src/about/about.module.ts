import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLogsModule } from '../audit-logs/audit-logs.module.js';
import { AboutController } from './about.controller.js';
import { AboutService } from './about.service.js';
import { AboutPage } from './entities/about-page.entity.js';

@Module({
  imports: [TypeOrmModule.forFeature([AboutPage]), AuditLogsModule],
  controllers: [AboutController],
  providers: [AboutService],
  exports: [AboutService],
})
export class AboutModule {}
