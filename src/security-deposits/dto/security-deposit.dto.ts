import { Type } from 'class-transformer';
import { IsDateString, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export class CreateSecurityDepositPaymentDto {
  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(999999999999.99) amount: number;
  @Type(() => Number) @IsInt() @Min(1) paymentMethodId: number;
  @IsString() @MaxLength(100) senderAccountNumber: string;
  @IsString() @MaxLength(120) transactionId: string;
  @IsDateString() paymentDate: string;
  @IsString() @MaxLength(500) proofImageUrl: string;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
}

export class RejectSecurityDepositPaymentDto { @IsString() @MaxLength(1000) rejectionReason: string; }
