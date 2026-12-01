import { Injectable, Logger } from '@nestjs/common';
import { NeonPrismaService } from '../database/neon-prisma.service';

@Injectable()
export class HrService {
  private readonly logger = new Logger(HrService.name);
  private readonly memoryEmployees = new Map<string, any[]>();

  constructor(private readonly prisma: NeonPrismaService) {}

  private getMemoryTenantEmployees(tenantId: string) {
    if (!this.memoryEmployees.has(tenantId)) {
      if (tenantId === '30000000-0000-0000-0000-000000000001') {
        this.memoryEmployees.set(tenantId, [
          {
            id: '70000000-0000-0000-0000-000000000001',
            tenantId,
            employeeCode: 'EMP-1001',
            firstName: 'Kavin',
            lastName: 'Kumar',
            designation: 'Founder & CEO',
            department: { name: 'Executive' },
            salary: 150000,
            status: 'ACTIVE',
            email: 'kavin@zuno.com',
            skills: ['Enterprise Architecture', 'AI Systems', 'Cloud ERP'],
          },
          {
            id: '70000000-0000-0000-0000-000000000002',
            tenantId,
            employeeCode: 'EMP-1002',
            firstName: 'Rahul',
            lastName: 'Sharma',
            designation: 'Senior Cloud Architect',
            department: { name: 'Engineering' },
            salary: 95000,
            status: 'ACTIVE',
            email: 'rahul.sharma@zuno.com',
            skills: ['TypeScript', 'NestJS', 'PostgreSQL', 'Kubernetes'],
          },
        ]);
      } else {
        this.memoryEmployees.set(tenantId, []);
      }
    }
    return this.memoryEmployees.get(tenantId)!;
  }

  async getEmployees(tenantId: string) {
    if (!tenantId) return [];
    if (!this.prisma.isConnected) {
      return this.getMemoryTenantEmployees(tenantId);
    }

    try {
      return await this.prisma.employee.findMany({
        where: { tenantId },
        include: { department: true },
        orderBy: { createdAt: 'desc' },
      });
    } catch (e: any) {
      this.logger.error(`Error fetching employees: ${e.message}`);
      return [];
    }
  }

  async createEmployee(data: any, tenantId: string) {
    const empCode = data.employeeCode || `EMP-${Date.now().toString().slice(-4)}`;
    if (!this.prisma.isConnected) {
      const emp = {
        id: `emp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        tenantId,
        employeeCode: empCode,
        firstName: data.firstName,
        lastName: data.lastName || '',
        email: data.email || `${(data.firstName || 'emp').toLowerCase()}@company.com`,
        phone: data.phone || null,
        designation: data.designation || 'Staff',
        department: { name: data.departmentName || 'General' },
        salary: data.salary ? Number(data.salary) : 50000,
        skills: data.skills || [],
        experienceYears: data.experienceYears || null,
        education: data.education || null,
        workHistory: data.workHistory || null,
        resumeSummary: data.resumeSummary || null,
        status: 'ACTIVE',
      };
      this.getMemoryTenantEmployees(tenantId).unshift(emp);
      return emp;
    }

    // Ensure parent tenant exists to prevent P2003 foreign key violation
    const existingTenant = await this.prisma.tenant.findUnique({ where: { id: tenantId } }).catch(() => null);
    if (!existingTenant) {
      await this.prisma.tenant.create({
        data: {
          id: tenantId,
          code: `T-${tenantId.slice(0, 6).toUpperCase()}`,
          name: 'Workspace Tenant',
          plan: 'PRO_SAAS',
          status: 'ACTIVE',
        },
      }).catch(() => null);
    }

    let departmentId: string | null = null;
    if (data.departmentName) {
      let dept = await this.prisma.department.findFirst({
        where: { tenantId, name: { equals: data.departmentName, mode: 'insensitive' } },
      });
      if (!dept) {
        dept = await this.prisma.department.create({
          data: {
            tenantId,
            name: data.departmentName,
            code: `${data.departmentName.substring(0, 4).toUpperCase()}-${Date.now().toString().slice(-3)}`,
          },
        });
      }
      departmentId = dept.id;
    }

    return this.prisma.employee.create({
      data: {
        tenantId,
        departmentId,
        employeeCode: empCode,
        firstName: data.firstName || 'Employee',
        lastName: data.lastName || '',
        email: data.email || `${(data.firstName || 'emp').toLowerCase()}@company.com`,
        phone: data.phone || null,
        designation: data.designation || 'Staff',
        salary: data.salary ? Number(data.salary) : 50000,
        address: data.address || null,
        experienceYears: data.experienceYears ? Number(data.experienceYears) : null,
        skills: data.skills || undefined,
        education: data.education || undefined,
        workHistory: data.workHistory || undefined,
        certifications: data.certifications || undefined,
        linkedinUrl: data.linkedinUrl || null,
        resumeSummary: data.resumeSummary || null,
        resumeRawText: data.resumeRawText || null,
        status: 'ACTIVE',
      },
      include: { department: true },
    });
  }

  async getDepartments(tenantId: string) {
    if (!tenantId) return [];
    if (!this.prisma.isConnected) {
      return [
        { id: 'dept-1', name: 'Engineering', code: 'ENG' },
        { id: 'dept-2', name: 'Sales & Marketing', code: 'MKT' },
        { id: 'dept-3', name: 'Operations', code: 'OPS' },
        { id: 'dept-4', name: 'Human Resources', code: 'HR' },
      ];
    }
    return this.prisma.department.findMany({
      where: { tenantId },
      include: { _count: { select: { employees: true } } },
    });
  }

  async updateEmployee(
    tenantId: string,
    identifier: string,
    updates: { salary?: number; designation?: string; departmentName?: string; status?: string; phone?: string },
  ) {
    const ident = (identifier || '').trim().toLowerCase();
    const emps = await this.getEmployees(tenantId);
    const match = emps.find(
      (e: any) =>
        e.id === identifier ||
        e.employeeCode?.toLowerCase() === ident ||
        e.email?.toLowerCase() === ident ||
        `${e.firstName} ${e.lastName}`.trim().toLowerCase().includes(ident) ||
        e.firstName?.toLowerCase() === ident,
    );
    if (!match) return null;

    if (!this.prisma.isConnected) {
      if (updates.salary !== undefined) match.salary = Number(updates.salary);
      if (updates.designation) match.designation = updates.designation;
      if (updates.departmentName) match.department = { name: updates.departmentName };
      if (updates.status) match.status = updates.status.toUpperCase();
      if (updates.phone) match.phone = updates.phone;
      return match;
    }

    let departmentId = match.departmentId;
    if (updates.departmentName) {
      let dept = await this.prisma.department.findFirst({
        where: { tenantId, name: { equals: updates.departmentName, mode: 'insensitive' } },
      });
      if (!dept) {
        dept = await this.prisma.department.create({
          data: {
            tenantId,
            name: updates.departmentName,
            code: `${updates.departmentName.substring(0, 4).toUpperCase()}-${Date.now().toString().slice(-3)}`,
          },
        });
      }
      departmentId = dept.id;
    }

    return this.prisma.employee.update({
      where: { id: match.id },
      data: {
        ...(updates.salary !== undefined ? { salary: Number(updates.salary) } : {}),
        ...(updates.designation ? { designation: updates.designation } : {}),
        ...(updates.departmentName ? { departmentId } : {}),
        ...(updates.status ? { status: updates.status.toUpperCase() } : {}),
        ...(updates.phone ? { phone: updates.phone } : {}),
      },
      include: { department: true },
    });
  }

  async deleteEmployee(tenantId: string, identifier: string) {
    const ident = (identifier || '').trim().toLowerCase();
    const emps = await this.getEmployees(tenantId);
    const match = emps.find(
      (e: any) =>
        e.id === identifier ||
        e.employeeCode?.toLowerCase() === ident ||
        e.email?.toLowerCase() === ident ||
        `${e.firstName} ${e.lastName}`.trim().toLowerCase().includes(ident) ||
        e.firstName?.toLowerCase() === ident,
    );
    if (!match) return null;

    if (!this.prisma.isConnected) {
      const list = this.getMemoryTenantEmployees(tenantId);
      const idx = list.findIndex((e: any) => e.id === match.id);
      if (idx >= 0) list.splice(idx, 1);
      return match;
    }

    return this.prisma.employee.delete({
      where: { id: match.id },
    });
  }
}
