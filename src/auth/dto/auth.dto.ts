import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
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

  @ApiProperty({ example: 'arafat@skypayment.com' })
  @IsEmail()
  @MaxLength(255)
  email: string;

  @ApiPropertyOptional({ example: '01700000000' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone?: string;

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

  @ApiPropertyOptional({ example: 'Sky Agent Enterprise' })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  businessName?: string;

  @ApiPropertyOptional({ example: 'Dhaka, Bangladesh' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  address?: string;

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
  @ApiProperty({ example: 'admin@skypayment.com' })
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
  @ApiProperty({ example: 'admin@skypayment.com' })
  @IsEmail()
  @MaxLength(255)
  email: string;
}

export class ResetPasswordDto {
  @ApiProperty({ example: 'a1b2c3d4e5f6...' })
  @IsString()
  @IsNotEmpty()
  token: string;

  @ApiProperty({
    example: 'Correct-Horse-Battery-Staple',
    description: PASSWORD_POLICY_MESSAGE,
  })
  @IsString()
  @MinLength(PASSWORD_MIN_LENGTH, { message: PASSWORD_POLICY_MESSAGE })
  @MaxLength(128)
  newPassword: string;
}
