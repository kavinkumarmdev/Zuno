import { Module } from '@nestjs/common';
import { HrController } from './hr.controller';
import { HrService } from './hr.service';
import { AttendanceController } from './attendance.controller';
import { AttendanceService } from './attendance.service';
import { DatabaseModule } from '../database/database.module';
import { BiometricsModule } from '../biometrics/biometrics.module';

@Module({
  imports: [DatabaseModule, BiometricsModule],
  controllers: [HrController, AttendanceController],
  providers: [HrService, AttendanceService],
  exports: [HrService, AttendanceService],
})
export class HrModule {}
