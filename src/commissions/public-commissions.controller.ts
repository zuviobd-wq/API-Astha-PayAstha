import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../common/decorators/public.decorator.js';
import { CommissionsService } from './commissions.service.js';

@ApiTags('Public Commissions')
@Controller('api/v1/commissions/public')
export class PublicCommissionsController {
  constructor(private readonly commissionsService: CommissionsService) {}

  @Public()
  @Get('highlights')
  @ApiOperation({ summary: 'Get public aggregate commission totals and recipient names' })
  async getHighlights() {
    const data = await this.commissionsService.getPublicCommissionHighlights();
    return {
      success: true,
      message: 'Public commission highlights retrieved successfully',
      data,
    };
  }
}
