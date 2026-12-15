import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsIn,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { PlanStatus } from '../../common/enums/investment.enum.js';
import { CategoryTier } from '../../common/enums/category-tier.enum.js';

export class CreateInvestmentPlanDto {
  @ApiProperty({ example: 'Agent Banking' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  name: string;

  @ApiPropertyOptional({ example: 'agent-banking' })
  @IsOptional()
  @IsString()
  @MaxLength(180)
  slug?: string;

  @ApiProperty({ enum: [CategoryTier.A, CategoryTier.B], example: CategoryTier.A })
  @IsEnum(CategoryTier)
  @IsIn([CategoryTier.A, CategoryTier.B])
  categoryTier: CategoryTier;

  @ApiProperty({ example: 'Fast, reliable agent cash services.' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  shortDescription: string;

  @ApiProperty({ example: 'Full service description for the category page.' })
  @IsString()
  @IsNotEmpty()
  fullDescription: string;

  @ApiPropertyOptional({ example: 'https://cdn.example.com/category.jpg' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  thumbnailImage?: string | null;

  @ApiPropertyOptional({ example: 'https://cdn.example.com/category-banner.jpg' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  bannerImage?: string | null;

  @ApiPropertyOptional({ example: 1, default: 1, description: 'Daily commission for Tier A categories' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  dailyCommissionRate?: number;

  @ApiPropertyOptional({ example: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  cashInRate?: number;

  @ApiPropertyOptional({ example: 0.5, default: 0.5 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  cashOutRate?: number;

  @ApiProperty({ example: 100 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  minAmount: number;

  @ApiProperty({ example: 50000 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  maxAmount: number;

  @ApiProperty({ example: 30000, description: 'Fixed security deposit amount agents must submit for this category' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  securityDepositAmount: number;

  @ApiPropertyOptional({ example: 0, default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  displayOrder?: number;

  @ApiPropertyOptional({ enum: PlanStatus, default: PlanStatus.ACTIVE })
  @IsOptional()
  @IsEnum(PlanStatus)
  status?: PlanStatus;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isHomepageVisible?: boolean;

  @ApiPropertyOptional({ example: 'Most Popular' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  badgeText?: string | null;

  @ApiPropertyOptional({ example: 'Up to ৳50,000 / day' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  dailyLimitLabel?: string | null;

  @ApiPropertyOptional({ example: 'Instant – 5 mins' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  processingTime?: string | null;

  @ApiPropertyOptional({ example: 'Weekly payouts (GMT+6)' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  payoutSchedule?: string | null;

  @ApiPropertyOptional({ example: ['bKash', 'Nagad', 'Rocket', 'Bank'] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  supportedChannels?: string[];

  @ApiPropertyOptional({ example: ['Proof verified before credit', '24/7 admin chat support'] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  highlights?: string[];

  @ApiPropertyOptional({ example: 'Requires verified NID and approved security deposit.' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  eligibilityNote?: string | null;
}

export class UpdateInvestmentPlanDto {
  @ApiPropertyOptional()
  @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01)
  securityDepositAmount?: number;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(180)
  slug?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  shortDescription?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  fullDescription?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  thumbnailImage?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  bannerImage?: string | null;

  @ApiPropertyOptional({ description: 'Daily commission for Tier A categories' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  dailyCommissionRate?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  cashInRate?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  cashOutRate?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  minAmount?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  maxAmount?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  displayOrder?: number;

  @ApiPropertyOptional({ enum: PlanStatus })
  @IsOptional()
  @IsEnum(PlanStatus)
  status?: PlanStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isHomepageVisible?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(60)
  badgeText?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  dailyLimitLabel?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  processingTime?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  payoutSchedule?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  supportedChannels?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  highlights?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  eligibilityNote?: string | null;
}

export class UpdatePlanStatusDto {
  @ApiProperty({ enum: PlanStatus })
  @IsEnum(PlanStatus)
  status: PlanStatus;
}
