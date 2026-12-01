import { Injectable, Logger, NotFoundException, BadRequestException } from '@nestjs/common';
import { NeonPrismaService } from '../database/neon-prisma.service';
import { HrService } from '../hr/hr.service';

@Injectable()
export class PayrollService {
  private readonly logger = new Logger(PayrollService.name);
  private readonly memoryPayrolls = new Map<string, any[]>();
  private readonly memoryBonuses = new Map<string, any[]>();

  constructor(
    private readonly prisma: NeonPrismaService,
    private readonly hrService: HrService,
  ) {}

  private getMemPayrolls(tenantId: string) {
    if (!this.memoryPayrolls.has(tenantId)) this.memoryPayrolls.set(tenantId, []);
    return this.memoryPayrolls.get(tenantId)!;
  }

  private getMemBonuses(tenantId: string) {
    if (!this.memoryBonuses.has(tenantId)) this.memoryBonuses.set(tenantId, []);
    return this.memoryBonuses.get(tenantId)!;
  }

  /**
   * Calculate monthly salary + attendance pro-rata + bonuses + tax/PF deductions
   * Strictly scoped to tenantId
   */
  async calculateMonthlyPayroll(
    tenantId: string,
    params: {
      month?: number;
      year?: number;
      workingDays?: number;
      employeeId?: string;
      taxPercent?: number;
      pfPercent?: number;
      overtimeHours?: number;
      strictAttendance?: boolean;
    },
  ) {
    const now = new Date();
    const month = params.month || now.getMonth() + 1;
    const year = params.year || now.getFullYear();
    const workingDays = params.workingDays && params.workingDays > 0 ? params.workingDays : 22;
    const taxPercent = params.taxPercent !== undefined ? Number(params.taxPercent) : 5;
    const pfPercent = params.pfPercent !== undefined ? Number(params.pfPercent) : 6;

    const employees = await this.hrService.getEmployees(tenantId);
    const targets = params.employeeId
      ? employees.filter((e: any) => e.id === params.employeeId)
      : employees.filter((e: any) => e.status === 'ACTIVE');

    if (targets.length === 0) {
      return { month, year, count: 0, totalNetPayroll: 0, records: [] };
    }

    const startDate = new Date(Date.UTC(year, month - 1, 1));
    const endDate = new Date(Date.UTC(year, month, 0, 23, 59, 59));

    const results: any[] = [];

    for (const emp of targets) {
      const baseSalary = Number(emp.salary || 0);
      let presentDays = workingDays;
      let leaveDays = 0;

      if (this.prisma.isConnected) {
        const attendanceLogs = await this.prisma.attendance.findMany({
          where: {
            tenantId,
            employeeId: emp.id,
            date: { gte: startDate, lte: endDate },
          },
        });

        if (attendanceLogs.length > 0 || params.strictAttendance) {
          let pCount = 0;
          let lCount = 0;
          for (const log of attendanceLogs) {
            if (log.status === 'PRESENT') pCount += 1;
            else if (log.status === 'HALF_DAY') pCount += 0.5;
            else if (log.status === 'ON_LEAVE') {
              pCount += 1; // Paid leave
              lCount += 1;
            }
          }
          // If strictAttendance is false and only partial month is logged, don't penalize unlogged future days unless explicit
          if (params.strictAttendance) {
            presentDays = Math.min(workingDays, pCount);
          } else {
            const absentLogs = attendanceLogs.filter((l) => l.status === 'ABSENT').length;
            const halfLogs = attendanceLogs.filter((l) => l.status === 'HALF_DAY').length;
            presentDays = Math.max(0, workingDays - absentLogs - halfLogs * 0.5);
          }
          leaveDays = lCount;
        }
      }

      // Fetch approved bonuses for this employee in (month, year)
      let bonusAmount = 0;
      if (this.prisma.isConnected) {
        const bonuses = await this.prisma.bonusRecord.findMany({
          where: {
            tenantId,
            employeeId: emp.id,
            month,
            year,
            status: { in: ['APPROVED', 'PAID'] },
          },
        });
        bonusAmount = bonuses.reduce((sum, b) => sum + Number(b.amount || 0), 0);
      } else {
        const bonuses = this.getMemBonuses(tenantId).filter(
          (b) => b.employeeId === emp.id && b.month === month && b.year === year,
        );
        bonusAmount = bonuses.reduce((sum, b) => sum + Number(b.amount || 0), 0);
      }

      const overtimeHours = Number(params.overtimeHours || 0);
      const dailyRate = baseSalary / workingDays;
      const hourlyRate = dailyRate / 8;
      const earnedBase = Math.round(dailyRate * presentDays * 100) / 100;
      const overtimePay = Math.round(overtimeHours * hourlyRate * 1.5 * 100) / 100;
      const grossPay = earnedBase + overtimePay + bonusAmount;
      const deductions = Math.round(earnedBase * (pfPercent / 100) * 100) / 100;
      const taxAmount = Math.round(grossPay * (taxPercent / 100) * 100) / 100;
      const netSalary = Math.max(0, Math.round((grossPay - deductions - taxAmount) * 100) / 100);

      if (this.prisma.isConnected) {
        const record = await this.prisma.payrollRecord.upsert({
          where: {
            tenantId_employeeId_month_year: {
              tenantId,
              employeeId: emp.id,
              month,
              year,
            },
          },
          update: {
            baseSalary,
            workingDays,
            presentDays,
            leaveDays,
            overtimeHours,
            overtimePay,
            bonusAmount,
            deductions,
            taxAmount,
            netSalary,
            notes: `Auto-calculated (${presentDays}/${workingDays} days, Bonus: ${bonusAmount})`,
          },
          create: {
            tenantId,
            employeeId: emp.id,
            month,
            year,
            baseSalary,
            workingDays,
            presentDays,
            leaveDays,
            overtimeHours,
            overtimePay,
            bonusAmount,
            deductions,
            taxAmount,
            netSalary,
            status: 'DRAFT',
            notes: `Auto-calculated (${presentDays}/${workingDays} days, Bonus: ${bonusAmount})`,
          },
          include: {
            employee: {
              select: { id: true, firstName: true, lastName: true, employeeCode: true, designation: true, email: true },
            },
          },
        });
        results.push(record);
      } else {
        const memList = this.getMemPayrolls(tenantId);
        const existingIdx = memList.findIndex(
          (r) => r.employeeId === emp.id && r.month === month && r.year === year,
        );
        const record = {
          id: existingIdx >= 0 ? memList[existingIdx].id : `pay-${Date.now()}-${emp.id.slice(-4)}`,
          tenantId,
          employeeId: emp.id,
          month,
          year,
          baseSalary,
          workingDays,
          presentDays,
          leaveDays,
          overtimeHours,
          overtimePay,
          bonusAmount,
          deductions,
          taxAmount,
          netSalary,
          status: 'DRAFT',
          employee: {
            id: emp.id,
            firstName: emp.firstName,
            lastName: emp.lastName,
            employeeCode: emp.employeeCode,
            designation: emp.designation,
            email: emp.email,
          },
          createdAt: new Date(),
        };
        if (existingIdx >= 0) memList[existingIdx] = record;
        else memList.unshift(record);
        results.push(record);
      }
    }

    const totalNetPayroll = results.reduce((sum, r) => sum + Number(r.netSalary || 0), 0);
    return {
      month,
      year,
      count: results.length,
      totalNetPayroll,
      records: results,
    };
  }

  /**
   * Award bonus (fixed or % of salary) to an employee inside tenantId
   */
  async awardBonus(
    tenantId: string,
    dto: {
      employeeIdentifier?: string;
      employeeId?: string;
      title?: string;
      type?: string;
      amount?: number;
      percentage?: number;
      month?: number;
      year?: number;
      reason?: string;
    },
  ) {
    const now = new Date();
    const month = dto.month || now.getMonth() + 1;
    const year = dto.year || now.getFullYear();

    const employees = await this.hrService.getEmployees(tenantId);
    const ident = (dto.employeeId || dto.employeeIdentifier || '').trim().toLowerCase();
    const emp = employees.find(
      (e: any) =>
        e.id === dto.employeeId ||
        e.employeeCode?.toLowerCase() === ident ||
        e.email?.toLowerCase() === ident ||
        `${e.firstName} ${e.lastName}`.toLowerCase().includes(ident) ||
        e.firstName?.toLowerCase() === ident,
    );

    if (!emp) {
      throw new NotFoundException(`Employee matching "${dto.employeeIdentifier || dto.employeeId}" not found in your organization.`);
    }

    const baseSalary = Number(emp.salary || 0);
    let bonusAmt = dto.amount ? Number(dto.amount) : 0;
    if (!bonusAmt && dto.percentage) {
      bonusAmt = Math.round(((baseSalary * Number(dto.percentage)) / 100) * 100) / 100;
    }
    if (bonusAmt <= 0) {
      throw new BadRequestException('Please specify a valid positive bonus amount or percentage.');
    }

    const title = dto.title || `${dto.type || 'Performance'} Bonus`;
    const type = (dto.type || 'PERFORMANCE').toUpperCase();

    if (this.prisma.isConnected) {
      const bonus = await this.prisma.bonusRecord.create({
        data: {
          tenantId,
          employeeId: emp.id,
          title,
          type,
          amount: bonusAmt,
          percentage: dto.percentage ? Number(dto.percentage) : null,
          month,
          year,
          reason: dto.reason || 'Awarded via Zuno Payroll',
          status: 'APPROVED',
        },
        include: {
          employee: {
            select: { id: true, firstName: true, lastName: true, employeeCode: true, designation: true },
          },
        },
      });
      // Automatically recalculate payroll for that employee & month if already drafted
      await this.calculateMonthlyPayroll(tenantId, { month, year, employeeId: emp.id }).catch(() => null);
      return bonus;
    }

    const bonus = {
      id: `bon-${Date.now()}`,
      tenantId,
      employeeId: emp.id,
      title,
      type,
      amount: bonusAmt,
      percentage: dto.percentage || null,
      month,
      year,
      reason: dto.reason || 'Awarded via Zuno Payroll',
      status: 'APPROVED',
      employee: {
        id: emp.id,
        firstName: emp.firstName,
        lastName: emp.lastName,
        employeeCode: emp.employeeCode,
        designation: emp.designation,
      },
      createdAt: new Date(),
    };
    this.getMemBonuses(tenantId).unshift(bonus);
    return bonus;
  }

  async getPayrollRecords(tenantId: string, month?: number, year?: number) {
    if (!this.prisma.isConnected) {
      return this.getMemPayrolls(tenantId).filter(
        (r) => (!month || r.month === month) && (!year || r.year === year),
      );
    }

    return this.prisma.payrollRecord.findMany({
      where: {
        tenantId,
        ...(month ? { month: Number(month) } : {}),
        ...(year ? { year: Number(year) } : {}),
      },
      include: {
        employee: {
          select: { id: true, firstName: true, lastName: true, employeeCode: true, designation: true, email: true },
        },
      },
      orderBy: [{ year: 'desc' }, { month: 'desc' }, { createdAt: 'desc' }],
    });
  }

  async getMyPayslips(tenantId: string, userId: string, employeeId?: string) {
    if (!this.prisma.isConnected) {
      const emps = await this.hrService.getEmployees(tenantId);
      const myEmp = emps.find((e: any) => e.id === employeeId || e.userId === userId);
      if (!myEmp) return { payslips: [], bonuses: [] };
      return {
        payslips: this.getMemPayrolls(tenantId).filter((r) => r.employeeId === myEmp.id),
        bonuses: this.getMemBonuses(tenantId).filter((b) => b.employeeId === myEmp.id),
      };
    }

    const isUuid = (v?: string) => !!v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
    const orFilters: any[] = [];
    if (isUuid(userId)) orFilters.push({ userId });
    if (isUuid(employeeId)) orFilters.push({ id: employeeId });
    if (orFilters.length === 0) return { payslips: [], bonuses: [] };

    const emp = await this.prisma.employee.findFirst({
      where: {
        tenantId,
        OR: orFilters,
      },
    });
    if (!emp) return { payslips: [], bonuses: [] };

    const [payslips, bonuses] = await Promise.all([
      this.prisma.payrollRecord.findMany({
        where: { tenantId, employeeId: emp.id },
        orderBy: [{ year: 'desc' }, { month: 'desc' }],
      }),
      this.prisma.bonusRecord.findMany({
        where: { tenantId, employeeId: emp.id },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    return { employee: emp, payslips, bonuses };
  }

  async getBonuses(tenantId: string) {
    if (!this.prisma.isConnected) {
      return this.getMemBonuses(tenantId);
    }
    return this.prisma.bonusRecord.findMany({
      where: { tenantId },
      include: {
        employee: {
          select: { id: true, firstName: true, lastName: true, employeeCode: true, designation: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async updatePayrollStatus(tenantId: string, id: string, status: string) {
    const valid = ['DRAFT', 'APPROVED', 'PAID'];
    const nextStatus = status.toUpperCase();
    if (!valid.includes(nextStatus)) throw new BadRequestException('Invalid payroll status');

    if (!this.prisma.isConnected) {
      const rec = this.getMemPayrolls(tenantId).find((r) => r.id === id);
      if (!rec) throw new NotFoundException('Payroll record not found');
      rec.status = nextStatus;
      if (nextStatus === 'PAID') rec.paidAt = new Date();
      return rec;
    }

    const existing = await this.prisma.payrollRecord.findFirst({ where: { id, tenantId } });
    if (!existing) throw new NotFoundException('Payroll record not found in your organization');

    return this.prisma.payrollRecord.update({
      where: { id: existing.id },
      data: {
        status: nextStatus,
        ...(nextStatus === 'PAID' ? { paidAt: new Date() } : {}),
      },
    });
  }
}
