import { Module } from '@nestjs/common';
import { AiController } from './ai.controller';
import { AiService } from './ai.service';
import { AiTrainerService } from './ai-trainer.service';
import { DatabaseModule } from '../database/database.module';
import { HrModule } from '../hr/hr.module';
import { InventoryModule } from '../inventory/inventory.module';
import { FinanceModule } from '../finance/finance.module';
import { PayrollModule } from '../payroll/payroll.module';

@Module({
  imports: [DatabaseModule, HrModule, InventoryModule, FinanceModule, PayrollModule],
  controllers: [AiController],
  providers: [AiService, AiTrainerService],
  exports: [AiService, AiTrainerService],
})
export class AiModule {}
