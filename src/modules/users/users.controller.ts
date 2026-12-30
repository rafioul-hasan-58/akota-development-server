import {
  Body,
  Controller,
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
  UpdateUserRoleDto,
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
    summary: 'List users with pagination, search, role and status filters',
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
      'Email, role, password and membership number cannot be changed here. Saved payments retain their original shares.',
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

  @Patch(':id/role')
  @Roles(Role.SUPER_ADMIN)
  @ApiOperation({
    summary: 'Super admin: change another member between ADMIN and USER',
  })
  async updateRole(
    @Req() req: AuthenticatedRequest,
    @Param() params: UserIdParams,
    @Body() dto: UpdateUserRoleDto,
  ) {
    return {
      message: 'User role updated',
      data: await this.users.updateRole(req.user, params.id, dto),
    };
  }

  @Patch(':id/status')
  @ApiOperation({
    summary: 'Activate or terminate a user account',
    description:
      'Terminated accounts cannot authenticate. Self-status changes and super-admin status changes are forbidden.',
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
}
