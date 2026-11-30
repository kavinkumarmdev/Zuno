import { Controller, Get, Post, Patch, Body, Query, Param } from '@nestjs/common';
import { PayrollService } from './payroll.service';
import { RequirePermission } from '../common/decorators/require-permission.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtPayload } from '@zuno/shared-types';

@Controller('payroll')
export class PayrollController {
  constructor(private readonly payrollService: PayrollService) {}

  @Get('records')
  @RequirePermission('payroll:read')
  async getRecords(
    @CurrentUser() user: JwtPayload,
    @Query('month') month?: number,
    @Query('year') year?: number,
  ) {
    return this.payrollService.getPayrollRecords(user.tenantId, month, year);
  }

  @Get('my-payslips')
  @RequirePermission('payroll:self', 'payroll:read')
  async getMyPayslips(@CurrentUser() user: JwtPayload) {
    return this.payrollService.getMyPayslips(user.tenantId, user.sub, user.employeeId);
  }

  @Post('calculate')
  @RequirePermission('payroll:write')
  async calculatePayroll(@CurrentUser() user: JwtPayload, @Body() body: any) {
    return this.payrollService.calculateMonthlyPayroll(user.tenantId, body || {});
  }

  @Get('bonuses')
  @RequirePermission('payroll:read')
  async getBonuses(@CurrentUser() user: JwtPayload) {
    return this.payrollService.getBonuses(user.tenantId);
  }

  @Post('bonus')
  @RequirePermission('payroll:write')
  async awardBonus(@CurrentUser() user: JwtPayload, @Body() body: any) {
    return this.payrollService.awardBonus(user.tenantId, body);
  }

  @Patch('records/:id/status')
  @RequirePermission('payroll:write')
  async updateStatus(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() body: { status: string },
  ) {
    return this.payrollService.updatePayrollStatus(user.tenantId, id, body.status);
  }
}
