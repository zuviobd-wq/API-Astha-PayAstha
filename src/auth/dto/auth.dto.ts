import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsInt,
  MaxLength,
  MinLength,
} from 'class-validator';
import { AgentCategory } from '../../common/enums/agent-category.enum.js';
import {
  PASSWORD_MIN_LENGTH,
  PASSWORD_POLICY_MESSAGE,
} from '../../users/dto/create-user.dto.js';

function normalizeOptionalReferralCode(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const lower = trimmed.toLowerCase();
  if (lower === 'null' || lower === 'undefined') return undefined;
  if (trimmed.includes('ref=')) {
    try {
      const parsed = new URL(
        trimmed.startsWith('http')
          ? trimmed
          : `https://asthapay.site/${trimmed.replace(/^\/+/, '')}`,
      );
      const ref = parsed.searchParams.get('ref')?.trim();
      return ref ? ref.toUpperCase() : undefined;
    } catch {
      const match = /[?&]ref=([^&\s]+)/i.exec(trimmed);
      if (match?.[1]) {
        const extracted = decodeURIComponent(match[1]).trim().toUpperCase();
        return extracted || undefined;
      }
      return undefined;
    }
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return undefined;
  }
  return trimmed.toUpperCase();
}

export class RegisterDto {
  @ApiProperty({ example: 3, description: 'Selected active service category ID' })
  @Type(() => Number)
  @IsInt()
  categoryId: number;

  @ApiPropertyOptional({ enum: AgentCategory, example: AgentCategory.A, description: 'Legacy category tier; categoryId is authoritative' })
  @IsOptional()
  @IsEnum(AgentCategory)
  agentCategory?: AgentCategory;

  @ApiProperty({ example: 'Arafat Rahman' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  fullName: string;

  @ApiProperty({ example: 'arafat@asthapay.com' })
  @IsEmail()
  @MaxLength(255)
  email: string;

  @ApiPropertyOptional({ example: '01700000000' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone?: string;

  @ApiProperty({ example: '@arafat_sky', description: 'Telegram number or username' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty({ message: 'Telegram number or username is required' })
  @MaxLength(100)
  telegram: string;

  @ApiPropertyOptional({ example: '19951234567890' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  nidNumber?: string;

  @ApiPropertyOptional({
    type: 'string',
    format: 'binary',
    description: 'Optional NID front image, stored privately',
  })
  @IsOptional()
  @IsString()
  nidFrontImage?: string;

  @ApiPropertyOptional({
    type: 'string',
    format: 'binary',
    description: 'Optional NID back image, stored privately',
  })
  @IsOptional()
  @IsString()
  nidBackImage?: string;

  @ApiPropertyOptional({ example: 'AsthaPay Agent Enterprise' })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  businessName?: string;

  @ApiPropertyOptional({ example: 'Dhaka, Bangladesh' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  address?: string;

  @ApiPropertyOptional({ example: 'SP8K3M9Q', description: 'Optional referring agent referral code' })
  @Transform(({ value }) => normalizeOptionalReferralCode(value))
  @IsOptional()
  @IsString()
  @MaxLength(20, { message: 'Referral code must be at most 20 characters' })
  referralCode?: string;

  @ApiProperty({
    example: 'Correct-Horse-Battery-Staple',
    description: PASSWORD_POLICY_MESSAGE,
  })
  @IsString()
  @MinLength(PASSWORD_MIN_LENGTH, { message: PASSWORD_POLICY_MESSAGE })
  @MaxLength(128)
  password: string;
}

export class LoginDto {
  @ApiProperty({ example: 'admin@asthapay.com' })
  @IsEmail()
  @MaxLength(255)
  email: string;

  @ApiProperty({ example: 'A-long-unique-passphrase' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  password: string;
}

export class ChangePasswordDto {
  @ApiProperty({ example: 'A-long-unique-passphrase' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  currentPassword: string;

  @ApiProperty({
    example: 'A-long-unique-passphrase',
    description: PASSWORD_POLICY_MESSAGE,
  })
  @IsString()
  @MinLength(PASSWORD_MIN_LENGTH, { message: PASSWORD_POLICY_MESSAGE })
  @MaxLength(128)
  newPassword: string;
}

export class ForgotPasswordDto {
  @ApiProperty({ example: 'admin@asthapay.com' })
  @IsEmail()
  @MaxLength(255)
  email: string;
}

export class ResetPasswordDto {
  @ApiProperty({ example: 'a1b2c3d4e5f6...' })
  @IsString()
  @IsNotEmpty()
  token: string;

  @ApiPropertyOptional({ example: 'SP8K3M9Q', description: 'Optional referring agent referral code' })
  @Transform(({ value }) => normalizeOptionalReferralCode(value))
  @IsOptional()
  @IsString()
  @MaxLength(20, { message: 'Referral code must be at most 20 characters' })
  referralCode?: string;

  @ApiProperty({
    example: 'Correct-Horse-Battery-Staple',
    description: PASSWORD_POLICY_MESSAGE,
  })
  @IsString()
  @MinLength(PASSWORD_MIN_LENGTH, { message: PASSWORD_POLICY_MESSAGE })
  @MaxLength(128)
  newPassword: string;
}
