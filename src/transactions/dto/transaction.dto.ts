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

export class CreateAgentTransactionDto {
  @ApiProperty({ example: 15000 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  amount: number;

  @ApiProperty({ example: 'AGENT_TRANSFER' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  transactionType: string;

  @ApiProperty({ example: 'TXN-20261207-001' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  referenceNumber: string;

  @ApiPropertyOptional({ example: 'idem-20261207-001' })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  idempotencyKey?: string;

  @ApiPropertyOptional({ example: 'Merchant #45' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  recipientInfo?: string;

  @ApiPropertyOptional({ example: 'Customer settlement' })
  @IsOptional()
  @IsString()
  notes?: string;
}
