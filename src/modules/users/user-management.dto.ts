import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type, Transform } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Role, UserStatus as AccountStatus } from '@prisma/client';

export class UserIdParams {
  @IsMongoId()
  @ApiProperty()
  id: string;
}

export enum UserStatus {
  ACTIVE = 'ACTIVE',
  TERMINATED = 'TERMINATED',
  ALL = 'ALL',
}

export class UpdateUserStatusDto {
  @IsEnum(AccountStatus)
  @ApiProperty({ enum: AccountStatus, example: AccountStatus.TERMINATED })
  status: AccountStatus;
}

export const EditableUserRole = {
  ADMIN: Role.ADMIN,
  USER: Role.USER,
} as const;
export type EditableUserRole =
  (typeof EditableUserRole)[keyof typeof EditableUserRole];

export class UpdateUserRoleDto {
  @IsEnum(EditableUserRole)
  @ApiProperty({ enum: EditableUserRole })
  role: EditableUserRole;
}

export class ListUsersQuery {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(100)
  @ApiPropertyOptional({
    description: 'Search name, email, membership number or mobile',
  })
  search?: string;

  @IsOptional()
  @IsEnum(Role)
  @ApiPropertyOptional({ enum: Role })
  role?: Role;

  @IsEnum(UserStatus)
  @ApiPropertyOptional({ enum: UserStatus, default: UserStatus.ACTIVE })
  status: UserStatus = UserStatus.ACTIVE;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000000)
  @ApiPropertyOptional({ default: 1 })
  page = 1;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  @ApiPropertyOptional({ default: 20 })
  limit = 20;
}
