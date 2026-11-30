import { Module } from '@nestjs/common';
import { PayrollController } from './payroll.controller';
import { PayrollService } from './payroll.service';
import { DatabaseModule } from '../database/database.module';
import { HrModule } from '../hr/hr.module';

@Module({
  imports: [DatabaseModule, HrModule],
  controllers: [PayrollController],
  providers: [PayrollService],
  exports: [PayrollService],
})
export class PayrollModule {}
