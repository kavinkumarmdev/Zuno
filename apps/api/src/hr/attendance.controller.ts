import { Controller, Get, Post, Body } from '@nestjs/common';
import { AttendanceService } from './attendance.service';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermission } from '../common/decorators/require-permission.decorator';
import { JwtPayload } from '@zuno/shared-types';

@Controller('hr/attendance')
export class AttendanceController {
  constructor(private readonly attendanceService: AttendanceService) {}

  @Get('my-status')
  @RequirePermission('attendance:self', 'attendance:read')
  async getMyStatus(@CurrentUser() user: JwtPayload) {
    return this.attendanceService.getMyAttendance(user);
  }

  @Post('mobile-punch')
  @RequirePermission('attendance:self', 'attendance:write')
  async mobilePunch(@CurrentUser() user: JwtPayload, @Body() body: any) {
    return this.attendanceService.mobilePunch(user, body);
  }

  @Get('team')
  @RequirePermission('attendance:read')
  async getTeamAttendance(@CurrentUser() user: JwtPayload) {
    return this.attendanceService.getTeamAttendance(user.tenantId);
  }
}
