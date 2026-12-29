import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { CommissionService } from './commission.service';

@Module({
  imports: [DatabaseModule],
  providers: [CommissionService],
  exports: [CommissionService],
})
export class CommissionModule {}
