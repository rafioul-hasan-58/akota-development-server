import { ApiProperty } from '@nestjs/swagger';
import {
  IsByteLength,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { EmailDto } from './email.dto';

export class VerifyOtpDto extends EmailDto {
  @ApiProperty({
    description: 'Six-digit password recovery code',
    example: '123456',
  })
  @IsString()
  @Matches(/^\d{6}$/)
  otp: string;
}

export class NewPasswordDto {
  @ApiProperty({
    minLength: 8,
    maxLength: 72,
    description: 'New password (8+ characters, at most 72 UTF-8 bytes)',
  })
  @IsString()
  @MinLength(8)
  @MaxLength(72)
  @IsByteLength(0, 72)
  newPassword: string;
}

export class ChangePasswordDto extends NewPasswordDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(72)
  @IsByteLength(0, 72)
  currentPassword: string;
}

export class ResetPasswordDto extends EmailDto {
  @ApiProperty({ description: 'Single-use token returned by verify-otp' })
  @IsString()
  @Matches(/^[a-f0-9]{64}$/)
  resetToken: string;

  @ApiProperty({ minLength: 8, maxLength: 72 })
  @IsString()
  @MinLength(8)
  @MaxLength(72)
  @IsByteLength(0, 72)
  newPassword: string;
}
