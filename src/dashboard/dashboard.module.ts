import { Module } from '@nestjs/common';
import { DashboardController } from './dashboard.controller.js';
import { DashboardService } from './dashboard.service.js';
import { PublicHomeController } from './public-home.controller.js';
import { PublicHomeService } from './public-home.service.js';

@Module({
  controllers: [DashboardController, PublicHomeController],
  providers: [DashboardService, PublicHomeService],
})
export class DashboardModule {}
