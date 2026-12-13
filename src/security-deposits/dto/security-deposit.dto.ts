import { Type } from 'class-transformer';
import { IsDateString, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';

export class CreateSecurityDepositPaymentDto {
  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(999999999999.99) amount: number;
  @Type(() => Number) @IsInt() @Min(1) paymentMethodId: number;
  @IsString() @IsNotEmpty() @MaxLength(100) senderAccountNumber: string;
  @IsString() @IsNotEmpty() @MaxLength(120) transactionId: string;
  @IsDateString() paymentDate: string;
  @IsString() @IsNotEmpty() @MaxLength(500) @Matches(/^https?:\/\//i, { message: 'proofImageUrl must be a valid HTTP/HTTPS URL' }) proofImageUrl: string;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
}

export class RejectSecurityDepositPaymentDto { @IsString() @MaxLength(1000) rejectionReason: string; }
