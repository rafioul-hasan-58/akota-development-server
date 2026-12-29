import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import type { Request } from 'express';
import { Roles } from '../../common/decorators/roles.decorator';
import { AuthGuard, JwtPayload } from '../../common/guards/auth.guard';
import {
  ConfigureAccountDto,
  CreateDepositDto,
  DuesQuery,
  MemberParams,
  MemberSearchQuery,
  MonthParams,
  OwnMonthParams,
  PreviewDto,
  ReceiptParams,
  YearQuery,
} from './deposit.dto';
import { DepositsService } from './deposits.service';

type AuthenticatedRequest = Request & { user: JwtPayload };

@ApiTags('Deposits')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('deposits')
export class DepositsController {
  constructor(private readonly deposits: DepositsService) {}

  @Get('me/overview')
  @ApiOperation({ summary: 'Your 12-month payment overview for a year' })
  overview(@Req() req: AuthenticatedRequest, @Query() query: YearQuery) {
    return this.deposits.overview(req.user.id, query.year);
  }

  @Get('me/months/:month')
  @ApiOperation({ summary: 'Your monthly balance and payment history' })
  month(@Req() req: AuthenticatedRequest, @Param() params: OwnMonthParams) {
    return this.deposits.month(req.user.id, params.month);
  }

  @Get('members')
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  @ApiOperation({
    summary: 'Admin: search members and deposit account/share history',
  })
  members(@Query() query: MemberSearchQuery) {
    return this.deposits.members(query);
  }

  @Get('dues')
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  @ApiOperation({
    summary: 'Admin: monthly dues, including unpaid and advance-paid months',
  })
  dues(@Query() query: DuesQuery) {
    return this.deposits.list(query);
  }

  @Post('members/:userId/account')
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  @ApiOperation({
    summary:
      'Admin: enroll in monthly deposits or schedule a future share change',
    description:
      'Snapshots the current purchasedShareCount. First effectiveMonth sets membership start. Later periods must be in future months with no payments at or beyond that month.',
  })
  configure(@Param() params: MemberParams, @Body() dto: ConfigureAccountDto) {
    return this.deposits.configure(params.userId, dto);
  }

  @Post('members/:userId/preview')
  @HttpCode(200)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  @ApiOperation({
    summary: 'Admin: preview selected months at the actual payment time',
  })
  preview(@Param() params: MemberParams, @Body() dto: PreviewDto) {
    return this.deposits.preview(params.userId, dto);
  }

  @Get('members/:userId/overview')
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'Admin: member yearly overview' })
  memberOverview(@Param() params: MemberParams, @Query() query: YearQuery) {
    return this.deposits.overview(params.userId, query.year);
  }

  @Get('members/:userId/months/:month')
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  @ApiOperation({ summary: 'Admin: member monthly balance and history' })
  memberMonth(@Param() params: MonthParams) {
    return this.deposits.month(params.userId, params.month);
  }

  @Post()
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  @ApiOperation({
    summary: 'Admin: record a deposit atomically; amounts are in paisa',
  })
  create(@Req() req: AuthenticatedRequest, @Body() dto: CreateDepositDto) {
    return this.deposits.create(dto, req.user.id);
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Deposit receipt (members can only read their own)',
  })
  receipt(@Req() req: AuthenticatedRequest, @Param() params: ReceiptParams) {
    return this.deposits.receipt(params.id, req.user);
  }
}
