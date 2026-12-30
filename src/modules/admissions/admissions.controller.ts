import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { AuthGuard, JwtPayload } from '../../common/guards/auth.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { MemberParams } from '../payments/payment.dto';
import {
  AdmissionHistoryParams,
  CreateAdmissionPaymentDto,
  UpdateAdmissionPaymentDto,
} from './admission.dto';
import { AdmissionsService } from './admissions.service';

@ApiTags('Admissions')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('admissions')
export class AdmissionsController {
  constructor(private readonly admissions: AdmissionsService) {}

  @Get('me')
  own(@Req() req: { user: JwtPayload }) {
    return this.admissions.overview(req.user, req.user.id);
  }

  @Get('members/:userId')
  member(@Req() req: { user: JwtPayload }, @Param() params: MemberParams) {
    return this.admissions.overview(req.user, params.userId);
  }

  @Post('members/:userId/history')
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  create(
    @Req() req: { user: JwtPayload },
    @Param() params: MemberParams,
    @Body() dto: CreateAdmissionPaymentDto,
  ) {
    return this.admissions.create(req.user, params.userId, dto);
  }

  @Patch('members/:userId/history/:id')
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  update(
    @Req() req: { user: JwtPayload },
    @Param() params: AdmissionHistoryParams,
    @Body() dto: UpdateAdmissionPaymentDto,
  ) {
    return this.admissions.update(req.user, params.userId, params.id, dto);
  }

  @Delete('members/:userId/history/:id')
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  delete(
    @Req() req: { user: JwtPayload },
    @Param() params: AdmissionHistoryParams,
  ) {
    return this.admissions.delete(req.user, params.userId, params.id);
  }
}
