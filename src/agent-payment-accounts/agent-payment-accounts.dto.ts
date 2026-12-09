import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import type { AgentAccountOwnership, AgentPaymentMethodType } from './agent-payment-accounts.entity.js';

export class CreateAgentPaymentAccountDto {
  @ApiProperty({ enum: ['MOBILE_BANKING', 'BANK'] })
  @IsIn(['MOBILE_BANKING', 'BANK'])
  methodType: AgentPaymentMethodType;

  @ApiPropertyOptional({ example: 'bKash' })
  @ValidateIf((dto: CreateAgentPaymentAccountDto) => dto.methodType === 'MOBILE_BANKING')
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  providerName?: string;

  @ApiProperty({ example: 'Aftab Farhan' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  accountHolderName: string;

  @ApiProperty({ example: '01712345678' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  accountNumber: string;

  @ApiProperty({ enum: ['PERSONAL', 'AGENT'] })
  @IsIn(['PERSONAL', 'AGENT'])
  accountOwnership: AgentAccountOwnership;

  @ApiPropertyOptional({ example: 'BRAC Bank' })
  @ValidateIf((dto: CreateAgentPaymentAccountDto) => dto.methodType === 'BANK')
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  bankName?: string;

  @ApiPropertyOptional({ example: 'Savings' })
  @ValidateIf((dto: CreateAgentPaymentAccountDto) => dto.methodType === 'BANK')
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  bankAccountType?: string;

  @ApiPropertyOptional({ example: 'Dhanmondi Branch' })
  @ValidateIf((dto: CreateAgentPaymentAccountDto) => dto.methodType === 'BANK')
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  branchName?: string;

  @ApiPropertyOptional({ example: '060261728' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  routingNumber?: string;

  @ApiPropertyOptional({ example: 'BRAKBDDH' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  swiftCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

export class UpdateAgentPaymentAccountDto extends PartialType(CreateAgentPaymentAccountDto) {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
