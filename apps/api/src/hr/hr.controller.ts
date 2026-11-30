import { Controller, Get, Post, Body } from '@nestjs/common';
import { HrService } from './hr.service';
import { RequirePermission } from '../common/decorators/require-permission.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtPayload } from '@zuno/shared-types';

@Controller('hr')
export class HrController {
  constructor(private readonly hrService: HrService) {}

  @Get('employees')
  @RequirePermission('hr:read')
  async listEmployees(@CurrentUser() user: JwtPayload) {
    return this.hrService.getEmployees(user.tenantId);
  }

  @Post('employees')
  @RequirePermission('hr:write')
  async addEmployee(@Body() data: any, @CurrentUser() user: JwtPayload) {
    return this.hrService.createEmployee(data, user.tenantId);
  }

  @Get('departments')
  @RequirePermission('hr:read')
  async listDepartments(@CurrentUser() user: JwtPayload) {
    return this.hrService.getDepartments(user.tenantId);
  }
}
