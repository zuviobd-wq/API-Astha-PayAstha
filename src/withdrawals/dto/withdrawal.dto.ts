import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { CommissionModelType } from '../../common/enums/investment.enum.js';

export class CreateWithdrawalDto {
  @ApiProperty({ example: 1500 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  amount: number;

  @ApiProperty({ example: 'BKASH' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  paymentMethod: string;

  @ApiProperty({ example: '01711000000 (Personal)' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  accountDetails: string;

  @ApiPropertyOptional({
    enum: CommissionModelType,
    default: CommissionModelType.FIXED,
  })
  @IsOptional()
  @IsEnum(CommissionModelType)
  commissionModel?: CommissionModelType;

  @ApiPropertyOptional({ example: 'wd-2026-12-07-001' })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  idempotencyKey?: string;
}

export class ProcessWithdrawalDto {
  @ApiPropertyOptional({ example: 'Processed via bKash' })
  @IsOptional()
  @IsString()
  adminRemarks?: string;
}

export class UpdateWithdrawalScheduleDto {
  @ApiProperty({
    example: 0,
    description: '0 = Sunday, 1 = Monday, 2 = Tuesday, 3 = Wednesday, 4 = Thursday, 5 = Friday, 6 = Saturday',
  })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(6)
  withdrawalDayIndex: number;
}
