import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import type { Request } from 'express';
import { AuthGuard, JwtPayload } from '../../common/guards/auth.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { AdminUpdateProfileDto } from '../../auth/dto/update-profile.dto';
import {
  ListUsersQuery,
  UserIdParams,
  UpdateUserStatusDto,
} from './user-management.dto';
import { UsersService } from './users.service';

type AuthenticatedRequest = Request & { user: JwtPayload };

@ApiTags('User management')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Roles(Role.ADMIN, Role.SUPER_ADMIN)
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @ApiOperation({
    summary:
      'List users with pagination, search, role and deletion-status filters',
  })
  list(@Req() req: AuthenticatedRequest, @Query() query: ListUsersQuery) {
    return this.users.list(req.user, query);
  }

  @Get(':id')
  @ApiOperation({
    summary:
      'Get full member profile without passwords or authentication secrets',
  })
  get(@Req() req: AuthenticatedRequest, @Param() params: UserIdParams) {
    return this.users.get(req.user, params.id);
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Update personal, nominee and share fields',
    description:
      'Email, role, password, membership number and deletion fields cannot be changed here. Deposit schedules remain unchanged.',
  })
  async update(
    @Req() req: AuthenticatedRequest,
    @Param() params: UserIdParams,
    @Body() dto: AdminUpdateProfileDto,
  ) {
    return {
      message: 'User updated',
      data: await this.users.update(req.user, params.id, dto),
    };
  }

  @Patch(':id/status')
  @ApiOperation({
    summary: 'Activate or terminate a user account',
    description:
      'Terminates access and invalidates sessions. Reactivation requires a fresh login. Self-status changes, super-admin status changes and changes to deleted accounts are forbidden.',
  })
  async updateStatus(
    @Req() req: AuthenticatedRequest,
    @Param() params: UserIdParams,
    @Body() dto: UpdateUserStatusDto,
  ) {
    return {
      message: 'User status updated',
      data: await this.users.updateStatus(req.user, params.id, dto),
    };
  }

  @Delete(':id')
  @ApiOperation({
    summary: 'Soft-delete a user and invalidate their sessions',
    description:
      'Preserves financial records. Self-deletion and deletion of super admins are forbidden. Repeating the request returns the existing deletion details.',
  })
  async delete(
    @Req() req: AuthenticatedRequest,
    @Param() params: UserIdParams,
  ) {
    return {
      message: 'User deactivated; financial history preserved',
      data: await this.users.delete(req.user, params.id),
    };
  }
}
