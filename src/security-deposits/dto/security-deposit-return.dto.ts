import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsNumber, IsNotEmpty, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export class CreateSecurityDepositReturnDto {
  @ApiProperty({ example: 10000 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  amount: number;

  @ApiProperty({ example: 'bKash' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  paymentMethod: string;

  @ApiProperty({ example: '01711000000 (Personal)' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  accountDetails: string;

  @ApiPropertyOptional({ example: 'deposit-return-2026-001' })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  idempotencyKey?: string;
}

export class ProcessSecurityDepositReturnDto {
  @ApiPropertyOptional({ example: 'Paid via bKash' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  adminRemarks?: string;
}
