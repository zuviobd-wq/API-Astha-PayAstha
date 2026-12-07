import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsDateString,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';

export class UpsertCommissionSettingDto {
  @ApiProperty({ example: 2 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  agentId: number;

  @ApiProperty({ example: 1.75 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(100)
  dailyCommissionRate: number;

  @ApiProperty({ example: '2026-12-08' })
  @IsDateString()
  effectiveFrom: string;

  @ApiPropertyOptional({ example: 'Adjusted rate for high-volume agent' })
  @IsOptional()
  @IsString()
  notes?: string;
}

export class GenerateCommissionsDto {
  @ApiPropertyOptional({ example: '2026-12-07' })
  @IsOptional()
  @IsDateString()
  date?: string;
}
