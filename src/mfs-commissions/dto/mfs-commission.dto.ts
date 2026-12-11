import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  MfsLimitMode,
  MfsLimitResetPolicy,
  MfsTransactionStatus,
  MfsTransactionType,
} from '../../common/enums/investment.enum.js';

export class CreateMfsTransactionDto {
  @ApiProperty({ example: 4, description: 'Published service category ID' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  categoryId: number;

  @ApiProperty({ example: 1, description: 'Active company payment method selected for this transaction' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  paymentMethodId: number;

  @ApiProperty({ enum: MfsTransactionType, example: MfsTransactionType.CASH_IN })
  @IsEnum(MfsTransactionType)
  transactionType: MfsTransactionType;

  @ApiProperty({ example: 10000 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  amount: number;

  @ApiProperty({ example: 'BKS-TRX-20261207-001' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  externalReferenceId: string;

  @ApiPropertyOptional({ example: '01711000000' })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  customerReference?: string;

  @ApiPropertyOptional({ example: 'Cash-In from customer' })
  @IsOptional()
  @IsString()
  notes?: string;

  @ApiPropertyOptional({ example: 'mfs-idem-001' })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  idempotencyKey?: string;
}

export class CreateAgentCashInRequestDto {
  @ApiProperty({ example: 4 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  categoryId: number;

  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  paymentMethodId: number;

  @ApiProperty({ example: 5000 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  amount: number;

  @ApiProperty({ example: '017XXXXXXXX' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  senderAccountNumber: string;

  @ApiProperty({ example: 'TRXID123456' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  externalReferenceId: string;

  @ApiProperty({ example: 'https://i.ibb.co/payment-proof.png' })
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(500)
  paymentScreenshotUrl: string;

  @ApiProperty({ example: 'cashin-request-uuid-1234' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  idempotencyKey: string;

  @ApiPropertyOptional({ example: 'Payment sent from personal wallet.' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

export class CreateAdminCashOutDto {
  @ApiProperty({ example: 4 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  categoryId: number;

  @ApiProperty({ example: 2000 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  amount: number;

  @ApiProperty({ example: 'admin-cashout-uuid-1234' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  idempotencyKey: string;

  @ApiPropertyOptional({ example: 'Company settlement' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

export class CreateAdminCashInDto {
  @ApiProperty({ example: 4 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  categoryId: number;

  @ApiProperty({ example: 5000 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(999999999999.99)
  amount: number;

  @ApiProperty({ example: 'admin-cashin-uuid-1234' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  idempotencyKey: string;

  @ApiPropertyOptional({ example: 'Manual account top-up' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

export class CreateAdminCashOperationRequestDto {
  @ApiProperty({ enum: MfsTransactionType })
  @IsEnum(MfsTransactionType)
  transactionType: MfsTransactionType;

  @ApiProperty({ example: 4 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  categoryId: number;

  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  paymentMethodId?: number;

  @ApiPropertyOptional({ example: 'bKash Personal' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  paymentMethodName?: string;

  @ApiPropertyOptional({ example: 'Sky Payment Admin' })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  destinationAccountHolder?: string;

  @ApiPropertyOptional({ example: 'Send money using Send Money option and upload screenshot.' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  paymentInstructions?: string;

  @ApiProperty({ example: 10000 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(999999999999.99)
  amount: number;

  @ApiProperty({ example: '017XXXXXXXX' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  destinationPaymentNumber: string;

  @ApiProperty({ example: 20, description: 'Deadline duration in minutes (1-1440)' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1440)
  deadlineMinutes: number;

  @ApiProperty({ example: 'admin-cash-operation-uuid' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  idempotencyKey: string;

  @ApiPropertyOptional({ example: 'Applicable commission follows the assigned category rate.' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  commissionNote?: string;

  @ApiPropertyOptional({ example: 'Please complete this request and upload the payment proof.' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

export class SubmitAdminCashOperationProofDto {
  @ApiPropertyOptional({ example: '017XXXXXXXX' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  senderAccountNumber?: string;

  @ApiPropertyOptional({ example: 'TXN123456' })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  agentTransactionId?: string;

  @ApiPropertyOptional({ example: 'Payment sent as requested.' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  message?: string;
}

export class RejectAgentCashInRequestDto {
  @ApiProperty({ example: 'Payment reference could not be verified.' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  reason: string;
}

export class VerifyMfsTransactionDto {
  @ApiPropertyOptional({
    example: 'RECONCILIATION',
    enum: ['PROVIDER_API', 'WEBHOOK', 'RECONCILIATION', 'ADMIN_REVIEW'],
  })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  verificationMethod?: string;

  @ApiPropertyOptional({ example: 'PROV-REF-998877' })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  providerReference?: string;

  @ApiPropertyOptional({ example: 'Verified against bKash Merchant statement' })
  @IsOptional()
  @IsString()
  remarks?: string;
}

export class UpdateMfsTransactionStatusDto {
  @ApiProperty({
    enum: [
      MfsTransactionStatus.PROCESSING,
      MfsTransactionStatus.FAILED,
      MfsTransactionStatus.REJECTED,
      MfsTransactionStatus.REVERSED,
      MfsTransactionStatus.REFUNDED,
    ],
  })
  @IsEnum(MfsTransactionStatus)
  status: MfsTransactionStatus;

  @ApiPropertyOptional({ example: 'Provider reference mismatch' })
  @IsOptional()
  @IsString()
  remarks?: string;
}

export class UpsertMfsCommissionSettingDto {
  @ApiPropertyOptional({
    description: 'Null/omitted = global default; number = individual agent override',
    example: 2,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  agentId?: number | null;

  @ApiProperty({ example: 0.5 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  cashInRate: number;

  @ApiProperty({ example: 1.0 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  cashOutRate: number;

  @ApiProperty({ example: 100 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  minTransactionAmount: number;

  @ApiProperty({ example: 50000 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  maxTransactionAmount: number;

  @ApiProperty({ example: 100000 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  dailyCombinedLimit: number;

  @ApiPropertyOptional({ example: 50000 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  dailyCashInLimit?: number | null;

  @ApiPropertyOptional({ example: 50000 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  dailyCashOutLimit?: number | null;

  @ApiPropertyOptional({ enum: MfsLimitMode, default: MfsLimitMode.COMBINED })
  @IsOptional()
  @IsEnum(MfsLimitMode)
  limitMode?: MfsLimitMode;

  @ApiPropertyOptional({
    enum: MfsLimitResetPolicy,
    default: MfsLimitResetPolicy.CALENDAR_DAY,
  })
  @IsOptional()
  @IsEnum(MfsLimitResetPolicy)
  resetPolicy?: MfsLimitResetPolicy;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;
}


export class UpdatePaymentChannelDto {
  @ApiPropertyOptional({ example: 'bKash Merchant' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({ example: '01700-000001' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  merchantAccountNumber?: string | null;

  @ApiPropertyOptional({ example: 'RECONCILIATION' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  verificationMode?: string;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
