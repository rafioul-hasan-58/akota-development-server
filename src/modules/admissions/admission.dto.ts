import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { PaymentMethod } from '@prisma/client';
import {
  IsDateString,
  IsEnum,
  IsInt,
  IsMongoId,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import { MemberParams } from '../payments/payment.dto';

export class AdmissionHistoryParams extends MemberParams {
  @ApiProperty()
  @IsMongoId()
  id: string;
}

export class CreateAdmissionPaymentDto {
  @ApiProperty({ minimum: 1, maximum: 29500 })
  @IsInt()
  @Min(1)
  @Max(29500)
  amount: number;

  @ApiPropertyOptional({ enum: PaymentMethod, default: PaymentMethod.CASH })
  @ValidateIf((_object: unknown, value: unknown) => value !== undefined)
  @IsEnum(PaymentMethod)
  method?: PaymentMethod;

  @ApiPropertyOptional()
  @ValidateIf((_object: unknown, value: unknown) => value !== undefined)
  @IsDateString({ strict: true })
  paidOn?: string;
}

export class UpdateAdmissionPaymentDto extends PartialType(
  CreateAdmissionPaymentDto,
  { skipNullProperties: false },
) {}
