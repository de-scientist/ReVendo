import { Global, Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { JobExecutionService } from './job-execution.service';

@Global()
@Module({
  imports: [DatabaseModule],
  providers: [JobExecutionService],
  exports: [JobExecutionService],
})
export class JobsModule {}
