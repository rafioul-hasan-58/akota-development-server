import { ApiProperty } from '@nestjs/swagger';
import { IsByteLength, IsString, MaxLength, MinLength } from 'class-validator';
import { EmailDto } from './email.dto';

export class LoginDto extends EmailDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(72)
  @IsByteLength(0, 72)
  password: string;
}
