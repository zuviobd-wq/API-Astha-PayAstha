import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../common/decorators/public.decorator.js';
import { PublicHomeService } from './public-home.service.js';

@ApiTags('Public Home')
@Controller('api/v1/public/home')
export class PublicHomeController {
  constructor(private readonly publicHomeService: PublicHomeService) {}

  @Get('stats')
  @Public()
  @ApiOperation({ summary: 'Get anonymized platform statistics for homepage' })
  async getStats() {
    const data = await this.publicHomeService.getStats();
    return {
      success: true,
      message: 'Public platform statistics retrieved',
      data,
    };
  }

  @Get('live-feed')
  @Public()
  @ApiOperation({ summary: 'Get anonymized live transaction feed for hero ticker' })
  async getLiveFeed(@Query('limit') limit?: string) {
    const parsed = limit ? Number(limit) : 8;
    const data = await this.publicHomeService.getLiveFeed(
      Number.isFinite(parsed) ? parsed : 8,
    );
    return {
      success: true,
      message: 'Public live feed retrieved',
      data,
    };
  }

  @Get('recent-activity')
  @Public()
  @ApiOperation({ summary: 'Get anonymized recent completed transactions for homepage' })
  async getRecentActivity(@Query('limit') limit?: string) {
    const parsed = limit ? Number(limit) : 8;
    const data = await this.publicHomeService.getRecentActivity(
      Number.isFinite(parsed) ? parsed : 8,
    );
    return {
      success: true,
      message: 'Public recent activity retrieved',
      data,
    };
  }

  @Get('agent-network')
  @Public()
  @ApiOperation({ summary: 'Get anonymized agent network distribution for homepage' })
  async getAgentNetwork() {
    const data = await this.publicHomeService.getAgentNetwork();
    return {
      success: true,
      message: 'Public agent network retrieved',
      data,
    };
  }
}
