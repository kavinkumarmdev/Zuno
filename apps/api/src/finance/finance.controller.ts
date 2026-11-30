import { Controller, Get } from '@nestjs/common';
import { FinanceService } from './finance.service';
import { RequirePermission } from '../common/decorators/require-permission.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtPayload } from '@zuno/shared-types';

@Controller('finance')
export class FinanceController {
  constructor(private readonly financeService: FinanceService) {}

  @Get('invoices')
  @RequirePermission('finance:read')
  async listInvoices(@CurrentUser() user: JwtPayload) {
    return this.financeService.getInvoices(user.tenantId);
  }

  @Get('metrics')
  @RequirePermission('finance:read', 'hr:read', 'inventory:read', 'attendance:self')
  async getMetrics(@CurrentUser() user: JwtPayload) {
    return this.financeService.getMetrics(user.tenantId);
  }
}
