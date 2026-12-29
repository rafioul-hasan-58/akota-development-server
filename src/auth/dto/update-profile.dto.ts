import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';

export class UpdateProfileDto {
  @ApiPropertyOptional({ example: 'Akota Member' })
  @ValidateIf((_object: unknown, value: unknown) => value !== undefined)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name?: string;

  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  fatherName?: string | null;

  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  motherName?: string | null;

  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  permanentAddress?: string | null;

  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  presentAddress?: string | null;

  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  occupation?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    example: '+8801712345678',
  })
  @IsOptional()
  @IsString()
  @Matches(/^\+?[0-9]{7,15}$/)
  mobileNumber?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description: 'Bangladesh NID: 10, 13, or 17 digits',
  })
  @IsOptional()
  @IsString()
  @Matches(/^(?:[0-9]{10}|[0-9]{13}|[0-9]{17})$/)
  nationalIdNumber?: string | null;

  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  nomineeName?: string | null;

  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  nomineeRelationship?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    example: '+8801812345678',
  })
  @IsOptional()
  @IsString()
  @Matches(/^\+?[0-9]{7,15}$/)
  nomineeMobileNumber?: string | null;
}

export class AdminUpdateProfileDto extends UpdateProfileDto {
  @ApiPropertyOptional({ nullable: true, type: String, maxLength: 100 })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  membershipNumber?: string | null;

  // purchasedShareCount
  @ApiPropertyOptional({
    nullable: true,
    type: Number,
    minimum: 0,
    description: 'Admin-managed share count',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2147483647)
  purchasedShareCount?: number | null;

  // monthlyInstallmentAmount
  @ApiPropertyOptional({
    nullable: true,
    type: Number,
    minimum: 0,
    description: 'Admin-managed monthly amount in paisa; 100 paisa = BDT 1',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2147483647)
  monthlyInstallmentAmount?: number | null;
}
