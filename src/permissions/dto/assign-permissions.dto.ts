import { ApiProperty } from '@nestjs/swagger';
import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsNotEmpty,
  IsString,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class UserPermissionAssignmentItemDto {
  @ApiProperty({ example: 'donations.view' })
  @IsString()
  @IsNotEmpty()
  permissionKey: string;

  @ApiProperty({ example: true })
  @IsBoolean()
  granted: boolean;
}

export class AssignUserPermissionsDto {
  @ApiProperty({ type: [UserPermissionAssignmentItemDto] })
  @IsArray()
  @ArrayUnique((item: UserPermissionAssignmentItemDto) => item.permissionKey)
  @ValidateNested({ each: true })
  @Type(() => UserPermissionAssignmentItemDto)
  permissions: UserPermissionAssignmentItemDto[];
}

export class AssignRolePermissionsDto {
  @ApiProperty({
    type: [String],
    example: ['dashboard.view', 'employees.view', 'employees.create'],
  })
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  permissionKeys: string[];
}
