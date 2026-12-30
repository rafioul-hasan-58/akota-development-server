import { ApiProperty } from '@nestjs/swagger';
import { IsString, Matches } from 'class-validator';

export class FundQuery {
  @ApiProperty({
    example: '2026-07',
    description: 'First month of the six consecutive months to return (YYYY-MM).',
  })
  @IsString()
  @Matches(/^(19\d{2}|[2-9]\d{3})-(0[1-9]|1[0-2])$/)
  startMonth: string;
}
