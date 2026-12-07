import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import {
  PaymentMethodType,
  PlanStatus,
} from '../../common/enums/investment.enum.js';

export class CreatePaymentMethodDto {
  @ApiProperty({ enum: PaymentMethodType, example: PaymentMethodType.BKASH })
  @IsEnum(PaymentMethodType)
  methodName: PaymentMethodType;

  @ApiProperty({ example: 'Sky Payment Ltd' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  accountHolderName: string;

  @ApiProperty({ example: '01711000000' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  accountNumber: string;

  @ApiProperty({ example: 'MERCHANT' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  accountType: string;

  @ApiPropertyOptional({ example: 'BRAC Bank' })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  bankName?: string;

  @ApiPropertyOptional({ example: 'Gulshan Branch' })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  branchName?: string;

  @ApiProperty({ example: 'Send money using reference and submit TrxID.' })
  @IsString()
  @IsNotEmpty()
  instructions: string;

  @ApiPropertyOptional({ example: 'https://cdn.example.com/qr.png' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  qrCodeUrl?: string;

  @ApiPropertyOptional({ enum: PlanStatus, default: PlanStatus.ACTIVE })
  @IsOptional()
  @IsEnum(PlanStatus)
  status?: PlanStatus;
}

export class UpdatePaymentMethodDto {
  @ApiPropertyOptional({ enum: PaymentMethodType })
  @IsOptional()
  @IsEnum(PaymentMethodType)
  methodName?: PaymentMethodType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(150)
  accountHolderName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  accountNumber?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(50)
  accountType?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(150)
  bankName?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(150)
  branchName?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  instructions?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  qrCodeUrl?: string | null;

  @ApiPropertyOptional({ enum: PlanStatus })
  @IsOptional()
  @IsEnum(PlanStatus)
  status?: PlanStatus;
}
