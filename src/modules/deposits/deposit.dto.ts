import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsDateString,
  IsEnum,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { PaymentMethod } from '@prisma/client';

export const MONTH_PATTERN = /^(20\d{2}|2100)-(0[1-9]|1[0-2])$/;
export const MAX_MONEY = 2147483647;

export class MemberParams {
  @IsMongoId()
  @ApiProperty()
  userId: string;
}

export class ReceiptParams {
  @IsMongoId()
  @ApiProperty()
  id: string;
}

export class MonthParams extends MemberParams {
  @Matches(MONTH_PATTERN)
  @ApiProperty({ example: '2027-01' })
  month: string;
}

export class OwnMonthParams {
  @Matches(MONTH_PATTERN)
  @ApiProperty({ example: '2027-01' })
  month: string;
}

export class YearQuery {
  @Type(() => Number)
  @IsInt()
  @Min(2000)
  @Max(2100)
  @ApiProperty({ example: 2027 })
  year: number;
}

export class MemberSearchQuery {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  @ApiPropertyOptional()
  search?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @ApiPropertyOptional({ default: 1 })
  page = 1;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  @ApiPropertyOptional({ default: 20 })
  limit = 20;
}

export class DuesQuery extends MemberSearchQuery {
  @Matches(MONTH_PATTERN)
  @ApiProperty({ example: '2027-01' })
  month: string;

  @IsOptional()
  @IsEnum({ UNPAID: 'UNPAID', PARTIAL: 'PARTIAL', PAID: 'PAID' })
  @ApiPropertyOptional({ enum: ['UNPAID', 'PARTIAL', 'PAID'] })
  paymentStatus?: string;

  @IsOptional()
  @IsEnum({ PENDING: 'PENDING', ON_TIME: 'ON_TIME', LATE: 'LATE' })
  @ApiPropertyOptional({ enum: ['PENDING', 'ON_TIME', 'LATE'] })
  timingStatus?: string;
}

export class ConfigureAccountDto {
  @Matches(MONTH_PATTERN)
  @ApiProperty({
    description:
      'First applicable month, or effective month of a new share period',
    example: '2027-01',
  })
  effectiveMonth: string;
}

export class PreviewDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(120)
  @ArrayUnique()
  @Matches(MONTH_PATTERN, { each: true })
  @ApiProperty({ example: ['2027-01', '2027-02'] })
  months: string[];

  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/)
  @ApiPropertyOptional({ example: '2027-01-01T12:00:00+06:00' })
  paidAt?: string;
}

export class AllocationDto {
  @Matches(MONTH_PATTERN)
  @ApiProperty({ example: '2027-01' })
  month: string;

  @IsInt()
  @Min(1)
  @Max(MAX_MONEY)
  @ApiProperty({
    description: 'Amount in paisa; backend applies principal first, then fine',
    example: 600000,
  })
  amount: number;
}

export class CreateDepositDto {
  @IsMongoId()
  @ApiProperty()
  userId: string;

  @IsUUID('4')
  @ApiProperty({
    description:
      'Client-generated UUID v4; reuse only when retrying this exact payment',
  })
  requestId: string;

  @IsInt()
  @Min(1)
  @Max(MAX_MONEY)
  @ApiProperty({ description: 'Total received in paisa', example: 600000 })
  amount: number;

  @IsEnum(PaymentMethod)
  @ApiProperty({ enum: PaymentMethod })
  paymentMethod: PaymentMethod;

  @IsDateString({ strict: true })
  @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/)
  @ApiProperty({ example: '2027-01-01T12:00:00+06:00' })
  paidAt: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(120)
  @ArrayUnique((allocation: AllocationDto) => allocation.month)
  @ValidateNested({ each: true })
  @Type(() => AllocationDto)
  @ApiProperty({ type: [AllocationDto] })
  allocations: AllocationDto[];

  @IsOptional()
  @IsString()
  @MaxLength(150)
  @ApiPropertyOptional()
  reference?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  @ApiPropertyOptional()
  notes?: string;
}
