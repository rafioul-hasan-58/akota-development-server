import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiProperty,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { Role } from '@prisma/client';
import type { Request } from 'express';
import { AuthService } from './auth.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { EmailDto } from './dto/email.dto';
import {
  ChangePasswordDto,
  ResetPasswordDto,
  VerifyOtpDto,
} from './dto/password.dto';
import {
  AdminUpdateProfileDto,
  UpdateProfileDto,
} from './dto/update-profile.dto';
import { AuthGuard, JwtPayload } from '../common/guards/auth.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { IsMongoId } from 'class-validator';

class UserIdParams {
  @ApiProperty({
    example: '507f1f77bcf86cd799439011',
    description: 'Member MongoDB ID',
  })
  @IsMongoId()
  id: string;
}

type AuthenticatedRequest = Request & { user: JwtPayload };

@ApiTags('Authentication')
@ApiResponse({ status: 400, description: 'Invalid request data.' })
@ApiResponse({
  status: 429,
  description: 'Too many requests. Try again later.',
})
@UseGuards(ThrottlerGuard)
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @ApiOperation({ summary: 'Register with name, email, and password' })
  @ApiResponse({
    status: 201,
    description: 'User registered. Sign in to obtain an access token.',
  })
  @ApiResponse({ status: 409, description: 'Email already in use.' })
  async register(@Body() dto: RegisterDto) {
    return {
      message: 'Registration successful',
      data: await this.authService.register(dto),
    };
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiOperation({ summary: 'Login with email and password' })
  @ApiResponse({
    status: 200,
    description: 'Access token and basic user details.',
  })
  @ApiResponse({ status: 401, description: 'Invalid credentials.' })
  async login(@Body() dto: LoginDto) {
    return {
      message: 'Login successful',
      data: await this.authService.login(dto),
    };
  }

  @Get('me')
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get your complete profile' })
  async me(@Req() request: AuthenticatedRequest) {
    return { data: await this.authService.getMyProfile(request.user.id) };
  }

  @Patch('profile')
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Update personal and nominee details',
    description:
      'Email, password, role, shares, and membership number cannot be changed here. Send null to clear optional profile fields.',
  })
  async profile(
    @Req() request: AuthenticatedRequest,
    @Body() dto: UpdateProfileDto,
  ) {
    return {
      message: 'Profile updated',
      data: await this.authService.updateProfile(request.user.id, dto),
    };
  }

  @Patch('users/:id/profile')
  @UseGuards(AuthGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Admin: update member profile, shares, and installment amount',
    description:
      'Membership numbers are generated during registration and cannot be edited.',
  })
  @ApiResponse({ status: 403, description: 'Administrator access required.' })
  async adminProfile(
    @Req() request: AuthenticatedRequest,
    @Param() params: UserIdParams,
    @Body() dto: AdminUpdateProfileDto,
  ) {
    return {
      message: 'Member profile updated',
      data: await this.authService.adminUpdateProfile(
        params.id,
        dto,
        request.user,
      ),
    };
  }

  @Post('change-password')
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthGuard)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Change password using the current password',
    description: 'Invalidates all existing access tokens and recovery codes.',
  })
  changePassword(
    @Req() request: AuthenticatedRequest,
    @Body() dto: ChangePasswordDto,
  ) {
    return this.authService.changePassword(request.user.id, dto);
  }

  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @ApiOperation({
    summary: 'Request a password reset OTP by email',
    description:
      'Code expires in 10 minutes. 60-second resend cooldown; maximum 5 emails per account per hour. Response does not disclose account existence.',
  })
  forgotPassword(@Body() dto: EmailDto) {
    return this.authService.sendOtp(dto.email);
  }

  @Post('send-otp')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @ApiOperation({
    summary: 'Send or resend a password reset OTP',
    description:
      'Same recovery flow and shared account limits as forgot-password.',
  })
  sendOtp(@Body() dto: EmailDto) {
    return this.authService.sendOtp(dto.email);
  }

  @Post('verify-otp')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiOperation({
    summary: 'Exchange a password reset OTP for a single-use reset token',
    description:
      'A code permits at most 5 incorrect attempts. The reset token expires in 10 minutes and cannot authenticate API requests.',
  })
  async verifyOtp(@Body() dto: VerifyOtpDto) {
    return {
      message: 'Code verified',
      data: await this.authService.verifyOtp(dto),
    };
  }

  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @ApiOperation({
    summary: 'Set a new password using the verified reset token',
    description:
      'Requires email, resetToken, and newPassword. Invalidates all access tokens.',
  })
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto);
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Sign out from all devices',
    description: 'Invalidates all current access tokens for this account.',
  })
  logout(@Req() request: AuthenticatedRequest) {
    return this.authService.logout(request.user.id);
  }
}
