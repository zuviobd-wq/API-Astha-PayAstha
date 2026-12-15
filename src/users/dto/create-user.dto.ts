import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  Allow,
  IsArray,
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsInt,
  IsString,
  MaxLength,
  MinLength,
  ValidateNested,
  ValidateIf,
} from 'class-validator';
import { RoleName } from '../../common/enums/role-name.enum.js';
import { UserStatus } from '../../common/enums/user-status.enum.js';
import { AgentCategory } from '../../common/enums/agent-category.enum.js';
import { UserPermissionAssignmentItemDto } from '../../permissions/dto/assign-permissions.dto.js';

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_POLICY_MESSAGE =
  'Password must be between 12 and 128 characters';

export class CreateUserDto {
  @ApiProperty({ example: 'Rahim Uddin' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  fullName: string;

  @ApiProperty({ example: 'rahim@asthapay.com' })
  @IsEmail()
  @MaxLength(255)
  email: string;

  @ApiPropertyOptional({ example: '01700000000' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone?: string;

  @ApiProperty({
    example: 'Correct-Horse-Battery-Staple',
    description: PASSWORD_POLICY_MESSAGE,
  })
  @IsString()
  @MinLength(PASSWORD_MIN_LENGTH, { message: PASSWORD_POLICY_MESSAGE })
  @MaxLength(128)
  password: string;

  @ApiPropertyOptional({ example: 'https://cdn.example.com/avatar.png' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  profileImage?: string;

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
  @Allow()
  @IsOptional()
  nidFrontImage?: string;

  @ApiPropertyOptional({
    type: 'string',
    format: 'binary',
    description: 'Optional NID back image, stored privately',
  })
  @Allow()
  @IsOptional()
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

  @ApiPropertyOptional({ enum: AgentCategory, description: 'Required when creating an agent or star account' })
  @ValidateIf((dto: CreateUserDto) => dto.role === RoleName.AGENT || dto.role === RoleName.STAR)
  @IsEnum(AgentCategory)
  agentCategory?: AgentCategory;

  @ApiPropertyOptional({ description: 'Configured service category selected for the new agent' })
  @ValidateIf((dto: CreateUserDto) => dto.role === RoleName.AGENT || dto.role === RoleName.STAR)
  @Type(() => Number)
  @IsInt()
  categoryId?: number;

  @ApiProperty({ enum: RoleName, example: RoleName.EMPLOYEE })
  @IsEnum(RoleName)
  role: RoleName;

  @ApiPropertyOptional({ enum: UserStatus, default: UserStatus.ACTIVE })
  @IsOptional()
  @IsEnum(UserStatus)
  status?: UserStatus;

  @ApiPropertyOptional({ type: [UserPermissionAssignmentItemDto] })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    if (typeof value === 'string') {
      try {
        return JSON.parse(value) as unknown;
      } catch {
        return value;
      }
    }
    return value;
  })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => UserPermissionAssignmentItemDto)
  permissions?: UserPermissionAssignmentItemDto[];
}
