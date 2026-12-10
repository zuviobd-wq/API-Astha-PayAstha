import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsNumber, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export class CreateSecurityDepositReturnDto {
  @ApiProperty({ example: 10000 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  amount: number;

  @ApiProperty({ example: 12, description: 'ID of one of the agent\'s saved active payment accounts' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  paymentAccountId: number;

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
