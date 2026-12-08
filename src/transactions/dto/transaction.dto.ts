import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsNotEmpty,
  IsEnum,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { AgentPayoutMethod, AgentTransactionType } from '../../common/enums/investment.enum.js';

export class CreateAgentTransactionDto {
  @ApiProperty({ example: 15000 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  amount: number;

  @ApiProperty({ enum: AgentTransactionType, example: AgentTransactionType.SEND_MONEY })
  @IsEnum(AgentTransactionType)
  transactionType: AgentTransactionType;

  @ApiPropertyOptional({ example: 'TXN-20261207-001' })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  referenceNumber?: string;

  @ApiProperty({ enum: AgentPayoutMethod, example: AgentPayoutMethod.NAGAD })
  @IsEnum(AgentPayoutMethod)
  payoutMethod: AgentPayoutMethod;

  @ApiProperty({ example: 'Rahim Uddin' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  accountHolderName: string;

  @ApiProperty({ example: '01712345678' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  accountNumber: string;

  @ApiPropertyOptional({ example: 'Dutch-Bangla Bank' })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  bankName?: string;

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

export class CompleteAgentTransactionDto {
  @ApiProperty({ example: 'NAGAD-TRX-923847' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  payoutReference: string;

  @ApiPropertyOptional({ example: 'Paid from company Nagad merchant account' })
  @IsOptional()
  @IsString()
  adminRemarks?: string;
}

export class RejectAgentTransactionDto {
  @ApiProperty({ example: 'Recipient account could not be verified' })
  @IsString()
  @IsNotEmpty()
  adminRemarks: string;
}
