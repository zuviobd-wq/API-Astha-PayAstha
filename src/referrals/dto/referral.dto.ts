import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumberString,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ReferralRewardStatus } from '../entities/referral-reward.entity.js';
import { ReferralWithdrawalStatus } from '../entities/referral-withdrawal.entity.js';

export class PaginationQueryDto {
  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 10 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 10;
}

export class ReferralBonusHistoryQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: ReferralRewardStatus })
  @IsOptional()
  @IsEnum(ReferralRewardStatus)
  status?: ReferralRewardStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  from?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  to?: string;

  @ApiPropertyOptional({ enum: [1, 2] })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(2)
  level?: number;
}

export class CreateReferralWithdrawalDto {
  @ApiProperty({ example: '400.00' })
  @IsNumberString()
  amount: string;

  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  paymentAccountId: number;

  @ApiPropertyOptional({ example: 'ref-wd-uuid-123' })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  idempotencyKey?: string;
}

export class AdminReferralWithdrawalsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: ReferralWithdrawalStatus })
  @IsOptional()
  @IsEnum(ReferralWithdrawalStatus)
  status?: ReferralWithdrawalStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  from?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  to?: string;
}

export class PayReferralWithdrawalDto {
  @ApiPropertyOptional({ example: 'TXN-BKASH-998877' })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  paymentReference?: string;

  @ApiPropertyOptional({ example: 'https://res.cloudinary.com/...' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  proofImageUrl?: string;

  @ApiPropertyOptional({ example: 'Paid via bKash' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  remarks?: string;
}

export class RejectReferralWithdrawalDto {
  @ApiProperty({ example: 'Account number unreachable' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason: string;
}

export class AdminReferralLeaderboardQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @ApiPropertyOptional({ enum: ['earned', 'referrals', 'pending', 'withdrawn'] })
  @IsOptional()
  @IsString()
  sortBy?: 'earned' | 'referrals' | 'pending' | 'withdrawn';
}

export class AdminReferralTreeQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  rootAgentId?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @ApiPropertyOptional({ default: 4 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(6)
  maxDepth?: number = 4;
}

export class UpdateReferralWithdrawalScheduleDto {
  @ApiProperty({
    example: 0,
    description:
      '0 = Sunday, 1 = Monday, 2 = Tuesday, 3 = Wednesday, 4 = Thursday, 5 = Friday, 6 = Saturday',
  })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(6)
  withdrawalDayIndex: number;
}
