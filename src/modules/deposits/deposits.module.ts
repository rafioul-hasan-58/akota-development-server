import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { DepositsController } from './deposits.controller';
import { DepositsService } from './deposits.service';

@Module({
  imports: [AuthModule],
  controllers: [DepositsController],
  providers: [DepositsService],
})
export class DepositsModule {}
