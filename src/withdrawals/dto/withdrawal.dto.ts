import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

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
  accountDetails: string;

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
