import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import type { Request } from 'express';
import { AuthGuard, JwtPayload } from '../../common/guards/auth.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import {
  CreatePaymentDto,
  MemberParams,
  PaymentParams,
  YearQuery,
} from './payment.dto';
import { PaymentsService } from './payments.service';

type AuthenticatedRequest = Request & { user: JwtPayload };

@ApiTags('Payments')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Get('me')
  own(@Req() req: AuthenticatedRequest, @Query() query: YearQuery) {
    return this.payments.overview(req.user, req.user.id, query.year);
  }

  @Get('members/:userId')
  member(
    @Req() req: AuthenticatedRequest,
    @Param() params: MemberParams,
    @Query() query: YearQuery,
  ) {
    return this.payments.overview(req.user, params.userId, query.year);
  }

  @Post('preview')
  @HttpCode(200)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  preview(@Req() req: AuthenticatedRequest, @Body() dto: CreatePaymentDto) {
    return this.payments.preview(req.user, dto);
  }

  @Post()
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  create(@Req() req: AuthenticatedRequest, @Body() dto: CreatePaymentDto) {
    return this.payments.create(req.user, dto);
  }

  @Delete(':id')
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  delete(@Req() req: AuthenticatedRequest, @Param() params: PaymentParams) {
    return this.payments.delete(req.user, params.id);
  }
}
