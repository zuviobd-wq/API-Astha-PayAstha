import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateInvestmentDto {
  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  planId: number;

  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  paymentMethodId: number;

  @ApiProperty({ example: 50000 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  amount: number;

  @ApiProperty({ example: 'TRX9988776655' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  transactionId: string;

  @ApiPropertyOptional({ example: 'https://i.ibb.co/example/proof.png' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  paymentScreenshotUrl?: string;

  @ApiPropertyOptional({ example: 'Paid via bKash merchant' })
  @IsOptional()
  @IsString()
  notes?: string;
}

export class RejectInvestmentDto {
  @ApiProperty({ example: 'Transaction ID could not be verified' })
  @IsString()
  @IsNotEmpty()
  rejectionReason: string;
}
