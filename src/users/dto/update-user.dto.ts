import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  Allow,
  IsEnum,
  IsOptional,
  IsInt,
  IsNumber,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { RoleName } from '../../common/enums/role-name.enum.js';
import { UserStatus } from '../../common/enums/user-status.enum.js';
import { AgentCategory } from '../../common/enums/agent-category.enum.js';

export class UpdateUserDto {
  @ApiPropertyOptional({ example: 'Rahim Uddin' })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  fullName?: string;

  @ApiPropertyOptional({ example: '01700000001', nullable: true })
  @Transform(({ value }) => (value === '' ? null : value))
  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone?: string | null;

  @ApiPropertyOptional({ example: '@arafat_sky', nullable: true })
  @Transform(({ value }) => (value === '' ? null : value))
  @IsOptional()
  @IsString()
  @MaxLength(100)
  telegram?: string | null;

  @ApiPropertyOptional({ example: 'https://cdn.example.com/avatar.png', nullable: true })
  @Transform(({ value }) => (value === '' ? null : value))
  @IsOptional()
  @IsString()
  @MaxLength(500)
  profileImage?: string | null;

  @ApiPropertyOptional({ example: '19951234567890', nullable: true })
  @Transform(({ value }) => (value === '' ? null : value))
  @IsOptional()
  @IsString()
  @MaxLength(50)
  nidNumber?: string | null;

  @ApiPropertyOptional({
    type: 'string',
    format: 'binary',
    description: 'Optional replacement NID front image, stored privately',
  })
  @Allow()
  @IsOptional()
  nidFrontImage?: string;

  @ApiPropertyOptional({
    type: 'string',
    format: 'binary',
    description: 'Optional replacement NID back image, stored privately',
  })
  @Allow()
  @IsOptional()
  nidBackImage?: string;

  @ApiPropertyOptional({ example: 'AsthaPay Agent Enterprise', nullable: true })
  @Transform(({ value }) => (value === '' ? null : value))
  @IsOptional()
  @IsString()
  @MaxLength(150)
  businessName?: string | null;

  @ApiPropertyOptional({ example: 'Dhaka, Bangladesh', nullable: true })
  @Transform(({ value }) => (value === '' ? null : value))
  @IsOptional()
  @IsString()
  @MaxLength(500)
  address?: string | null;

  @ApiPropertyOptional({ enum: AgentCategory })
  @IsOptional()
  @IsEnum(AgentCategory)
  agentCategory?: AgentCategory;

  @ApiPropertyOptional({ description: 'Configured category assigned to an agent' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  categoryId?: number;

  @ApiPropertyOptional({
    description: 'Admin override for Category A daily fixed commission rate (%)',
    example: 1.5,
    nullable: true,
  })
  @Transform(({ value }) => {
    if (value === '' || value === null || value === undefined) return value === '' ? null : value;
    return typeof value === 'string' ? Number(value) : value;
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  customDailyCommissionRate?: number | null;

  @ApiPropertyOptional({
    description: 'Admin override for Category B cash-in commission rate (%)',
    example: 1.25,
    nullable: true,
  })
  @Transform(({ value }) => {
    if (value === '' || value === null || value === undefined) return value === '' ? null : value;
    return typeof value === 'string' ? Number(value) : value;
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  customCashInRate?: number | null;

  @ApiPropertyOptional({
    description: 'Admin override for Category B cash-out commission rate (%)',
    example: 0.75,
    nullable: true,
  })
  @Transform(({ value }) => {
    if (value === '' || value === null || value === undefined) return value === '' ? null : value;
    return typeof value === 'string' ? Number(value) : value;
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  customCashOutRate?: number | null;

  @ApiPropertyOptional({ enum: RoleName })
  @IsOptional()
  @IsEnum(RoleName)
  role?: RoleName;
}

export class UpdateMyProfileDto {
  @ApiPropertyOptional({ example: 'Rahim Uddin' })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  fullName?: string;

  @ApiPropertyOptional({ example: '01700000001', nullable: true })
  @Transform(({ value }) => (value === '' ? null : value))
  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone?: string | null;

  @ApiPropertyOptional({ example: '@arafat_sky', nullable: true })
  @Transform(({ value }) => (value === '' ? null : value))
  @IsOptional()
  @IsString()
  @MaxLength(100)
  telegram?: string | null;

  @ApiPropertyOptional({ example: 'https://cdn.example.com/avatar.png', nullable: true })
  @Transform(({ value }) => (value === '' ? null : value))
  @IsOptional()
  @IsString()
  @MaxLength(500)
  profileImage?: string | null;

  @ApiPropertyOptional({ example: '19951234567890', nullable: true })
  @Transform(({ value }) => (value === '' ? null : value))
  @IsOptional()
  @IsString()
  @MaxLength(50)
  nidNumber?: string | null;

  @ApiPropertyOptional({
    type: 'string',
    format: 'binary',
    description: 'Optional replacement NID front image, stored privately',
  })
  @Allow()
  @IsOptional()
  nidFrontImage?: string;

  @ApiPropertyOptional({
    type: 'string',
    format: 'binary',
    description: 'Optional replacement NID back image, stored privately',
  })
  @Allow()
  @IsOptional()
  nidBackImage?: string;

  @ApiPropertyOptional({ example: 'AsthaPay Agent Enterprise', nullable: true })
  @Transform(({ value }) => (value === '' ? null : value))
  @IsOptional()
  @IsString()
  @MaxLength(150)
  businessName?: string | null;

  @ApiPropertyOptional({ example: 'Dhaka, Bangladesh', nullable: true })
  @Transform(({ value }) => (value === '' ? null : value))
  @IsOptional()
  @IsString()
  @MaxLength(500)
  address?: string | null;
}

export class UpdateUserStatusDto {
  @ApiProperty({ enum: UserStatus, example: UserStatus.ACTIVE })
  @IsEnum(UserStatus)
  status: UserStatus;
}
