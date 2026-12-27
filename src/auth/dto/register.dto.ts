import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsByteLength, IsString, MaxLength, MinLength } from 'class-validator';
import { EmailDto } from './email.dto';

export class RegisterDto extends EmailDto {
  @ApiProperty({ example: 'Akota Member', minLength: 2, maxLength: 100 })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name: string;

  @ApiProperty({
    minLength: 8,
    maxLength: 72,
    description: 'At least 8 characters and at most 72 UTF-8 bytes',
  })
  @IsString()
  @MinLength(8)
  @MaxLength(72)
  @IsByteLength(0, 72)
  password: string;
}
