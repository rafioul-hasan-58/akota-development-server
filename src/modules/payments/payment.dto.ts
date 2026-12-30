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
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import { PaymentMethod } from '@prisma/client';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class YearQuery {
  @ApiProperty()
  @Type(() => Number)
  @IsInt()
  @Min(1900)
  @Max(9999)
  year: number;
}

export class RecentPaymentsQuery {
  @ApiPropertyOptional({
    minimum: 1900,
    maximum: 9999,
    description: 'Installment year (not paidOn or createdAt year)',
  })
  @ValidateIf((_object: unknown, value: unknown) => value !== undefined)
  @Type(() => Number)
  @IsInt()
  @Min(1900)
  @Max(9999)
  year?: number;

  @ApiPropertyOptional({ default: 1, minimum: 1, maximum: 2147483647 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(2147483647)
  page: number = 1;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit: number = 20;
}

export class MemberParams {
  @ApiProperty()
  @IsMongoId()
  userId: string;
}

export class PaymentParams {
  @ApiProperty()
  @IsMongoId()
  id: string;
}

export class CreatePaymentDto extends YearQuery {
  @ApiProperty()
  @IsMongoId()
  userId: string;

  @ApiProperty({ type: [Number], example: [1, 2] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(12)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(12, { each: true })
  months: number[];

  @ApiProperty({ enum: PaymentMethod })
  @IsEnum(PaymentMethod)
  method: PaymentMethod;

  @ApiProperty({ example: '2026-12-29T12:00:00+06:00' })
  @IsDateString({ strict: true })
  paidOn: string;

  @ApiPropertyOptional({
    description:
      'Total fine in whole BDT across selected late months. Omit to calculate; zero waives it.',
  })
  @ValidateIf((_object: unknown, value: unknown) => value !== undefined)
  @IsInt()
  @Min(0)
  @Max(2147483647)
  fine?: number;
}
