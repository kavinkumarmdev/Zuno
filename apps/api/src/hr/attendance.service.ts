import {
  Injectable,
  Logger,
  BadRequestException,
  UnauthorizedException,
} from '@nestjs/common';
import { NeonPrismaService } from '../database/neon-prisma.service';
import { BiometricsService } from '../biometrics/biometrics.service';
import { HrService } from './hr.service';
import { JwtPayload } from '@zuno/shared-types';

@Injectable()
export class AttendanceService {
  private readonly logger = new Logger(AttendanceService.name);
  private readonly memoryAttendance = new Map<string, any[]>(); // keyed by tenantId

  constructor(
    private readonly prisma: NeonPrismaService,
    private readonly biometricsService: BiometricsService,
    private readonly hrService: HrService,
  ) {}

  private getMemAttendance(tenantId: string) {
    if (!this.memoryAttendance.has(tenantId)) this.memoryAttendance.set(tenantId, []);
    return this.memoryAttendance.get(tenantId)!;
  }

  private getTodayDateOnly(): Date {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  }

  private async resolveEmployeeForUser(user: JwtPayload): Promise<any> {
    if (this.prisma.isConnected) {
      let emp = await this.prisma.employee.findFirst({
        where: {
          tenantId: user.tenantId,
          OR: [
            ...(user.employeeId ? [{ id: user.employeeId }] : []),
            { userId: user.sub },
            { email: { equals: user.email, mode: 'insensitive' } },
          ],
        },
      });
      if (!emp) {
        emp = await this.prisma.employee.create({
          data: {
            tenantId: user.tenantId,
            userId: user.sub,
            employeeCode: `EMP-${Date.now().toString().slice(-4)}`,
            firstName: user.username || 'Staff',
            lastName: '',
            email: user.email,
            designation: user.userType,
            salary: 50000,
            status: 'ACTIVE',
          },
        });
      }
      return emp;
    }

    const emps = await this.hrService.getEmployees(user.tenantId);
    let emp = emps.find(
      (e: any) =>
        e.id === user.employeeId ||
        e.userId === user.sub ||
        e.email?.toLowerCase() === user.email?.toLowerCase(),
    );
    if (!emp) {
      emp = await this.hrService.createEmployee(
        {
          firstName: user.username || 'Staff',
          lastName: '',
          email: user.email,
          designation: user.userType,
          salary: 50000,
        },
        user.tenantId,
      );
    }
    return emp;
  }

  async getMyAttendance(user: JwtPayload) {
    const emp = await this.resolveEmployeeForUser(user);
    const today = this.getTodayDateOnly();

    let records: any[] = [];
    if (this.prisma.isConnected) {
      records = await this.prisma.attendance.findMany({
        where: { tenantId: user.tenantId, employeeId: emp.id },
        orderBy: { date: 'desc' },
        take: 31,
      });
    } else {
      records = this.getMemAttendance(user.tenantId)
        .filter((a) => a.employeeId === emp.id)
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    }

    const todayStr = today.toISOString().slice(0, 10);
    const todayRecord = records.find(
      (r) => new Date(r.date).toISOString().slice(0, 10) === todayStr,
    );

    return {
      employee: {
        id: emp.id,
        firstName: emp.firstName,
        lastName: emp.lastName,
        employeeCode: emp.employeeCode,
        designation: emp.designation,
      },
      today: todayRecord || null,
      history: records,
    };
  }

  async mobilePunch(
    user: JwtPayload,
    body: {
      action: 'CHECK_IN' | 'CHECK_OUT';
      verificationMethod: 'MOBILE_FINGERPRINT' | 'MOBILE_FACE';
      webauthnAssertion?: { credentialId: string; clientDataJSON?: string };
      faceDescriptor?: number[];
      deviceInfo?: string;
      locationLat?: number;
      locationLng?: number;
      remarks?: string;
    },
  ) {
    // 1. Strict Mobile Biometric Verification (NO skipping!)
    let verificationScore: number | undefined;
    if (body.verificationMethod === 'MOBILE_FINGERPRINT') {
      const ok = await this.biometricsService.verifyWebAuthnAssertion(
        user,
        body.webauthnAssertion as any,
      );
      if (!ok) {
        throw new UnauthorizedException('Smartphone fingerprint verification failed.');
      }
    } else if (body.verificationMethod === 'MOBILE_FACE') {
      const res = await this.biometricsService.verifyFaceDescriptor(
        user,
        body.faceDescriptor || [],
      );
      verificationScore = res.score;
      if (!res.matched) {
        throw new UnauthorizedException(
          `Face verification did not match enrolled face profile (Score: ${(res.score * 100).toFixed(1)}%).`,
        );
      }
    } else {
      throw new BadRequestException('Invalid mobile verification method. Use MOBILE_FINGERPRINT or MOBILE_FACE.');
    }

    const emp = await this.resolveEmployeeForUser(user);
    const today = this.getTodayDateOnly();
    const todayStr = today.toISOString().slice(0, 10);
    const now = new Date();

    if (this.prisma.isConnected) {
      const existing = await this.prisma.attendance.findUnique({
        where: {
          tenantId_employeeId_date: {
            tenantId: user.tenantId,
            employeeId: emp.id,
            date: today,
          },
        },
      });

      if (body.action === 'CHECK_IN') {
        if (existing?.checkInTime) {
          return {
            success: true,
            alreadyCheckedIn: true,
            record: existing,
            verificationScore,
            message: 'Already checked in today.',
          };
        }
        const record = await this.prisma.attendance.upsert({
          where: {
            tenantId_employeeId_date: {
              tenantId: user.tenantId,
              employeeId: emp.id,
              date: today,
            },
          },
          update: {
            checkInTime: now,
            status: 'PRESENT',
            verificationMethod: body.verificationMethod,
            deviceInfo: body.deviceInfo || 'Mobile Browser',
            locationLat: body.locationLat || null,
            locationLng: body.locationLng || null,
          },
          create: {
            tenantId: user.tenantId,
            employeeId: emp.id,
            date: today,
            checkInTime: now,
            status: 'PRESENT',
            verificationMethod: body.verificationMethod,
            deviceInfo: body.deviceInfo || 'Mobile Browser',
            locationLat: body.locationLat || null,
            locationLng: body.locationLng || null,
            remarks: body.remarks || null,
          },
        });
        return {
          success: true,
          record,
          verificationScore,
          message: `Checked in at ${now.toLocaleTimeString()} via ${body.verificationMethod}`,
        };
      } else {
        if (!existing || !existing.checkInTime) {
          throw new BadRequestException('Cannot check out before checking in today.');
        }
        const diffHours =
          Math.round(((now.getTime() - new Date(existing.checkInTime).getTime()) / (1000 * 60 * 60)) * 100) / 100;
        const record = await this.prisma.attendance.update({
          where: { id: existing.id },
          data: {
            checkOutTime: now,
            workHours: diffHours,
            status: diffHours < 4 ? 'HALF_DAY' : 'PRESENT',
          },
        });
        return {
          success: true,
          record,
          verificationScore,
          message: `Checked out at ${now.toLocaleTimeString()} (${diffHours} hrs logged)`,
        };
      }
    }

    // Memory fallback strictly scoped to user.tenantId
    const mem = this.getMemAttendance(user.tenantId);
    let existing = mem.find(
      (r) => r.employeeId === emp.id && new Date(r.date).toISOString().slice(0, 10) === todayStr,
    );

    if (body.action === 'CHECK_IN') {
      if (!existing) {
        existing = {
          id: `att-${Date.now()}`,
          tenantId: user.tenantId,
          employeeId: emp.id,
          employee: { firstName: emp.firstName, lastName: emp.lastName, employeeCode: emp.employeeCode },
          date: today,
          checkInTime: now,
          checkOutTime: null,
          workHours: null,
          status: 'PRESENT',
          verificationMethod: body.verificationMethod,
          deviceInfo: body.deviceInfo || 'Mobile Browser',
          locationLat: body.locationLat,
          locationLng: body.locationLng,
        };
        mem.unshift(existing);
      }
      return { success: true, record: existing, verificationScore, message: `Checked in at ${now.toLocaleTimeString()}` };
    } else {
      if (!existing || !existing.checkInTime) {
        throw new BadRequestException('Cannot check out before checking in today.');
      }
      const diffHours =
        Math.round(((now.getTime() - new Date(existing.checkInTime).getTime()) / (1000 * 60 * 60)) * 100) / 100;
      existing.checkOutTime = now;
      existing.workHours = diffHours;
      existing.status = diffHours < 4 ? 'HALF_DAY' : 'PRESENT';
      return { success: true, record: existing, verificationScore, message: `Checked out (${diffHours} hrs)` };
    }
  }

  async getTeamAttendance(tenantId: string) {
    if (this.prisma.isConnected) {
      return this.prisma.attendance.findMany({
        where: { tenantId },
        include: {
          employee: {
            select: { id: true, firstName: true, lastName: true, employeeCode: true, designation: true },
          },
        },
        orderBy: [{ date: 'desc' }, { checkInTime: 'desc' }],
        take: 100,
      });
    }
    return this.getMemAttendance(tenantId);
  }
}
