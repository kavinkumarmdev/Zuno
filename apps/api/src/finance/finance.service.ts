import { Injectable, Logger } from '@nestjs/common';
import { NeonPrismaService } from '../database/neon-prisma.service';

@Injectable()
export class FinanceService {
  private readonly logger = new Logger(FinanceService.name);

  constructor(private readonly prisma: NeonPrismaService) {}

  async getInvoices(tenantId: string) {
    if (!tenantId) return [];
    if (!this.prisma.isConnected) {
      if (tenantId !== '30000000-0000-0000-0000-000000000001') return [];
      return [
        {
          id: 'inv-demo-1',
          tenantId,
          invoiceNumber: 'INV-2026-001',
          customer: { name: 'Acme Global Corp' },
          totalAmount: 14500.0,
          status: 'PAID',
          issueDate: new Date(),
          items: [{ description: 'Cloud Architecture & ERP Onboarding', quantity: 1, amount: 14500.0 }],
        },
        {
          id: 'inv-demo-2',
          tenantId,
          invoiceNumber: 'INV-2026-002',
          customer: { name: 'Nexus Logistics' },
          totalAmount: 4800.0,
          status: 'SENT',
          issueDate: new Date(),
          items: [{ description: 'Hardware Provisioning (Monitors & Peripherals)', quantity: 4, amount: 4800.0 }],
        },
      ];
    }

    try {
      return await this.prisma.invoice.findMany({
        where: { tenantId },
        include: { customer: true, items: true },
        orderBy: { createdAt: 'desc' },
      });
    } catch (e: any) {
      this.logger.error(`Error fetching invoices: ${e.message}`);
      return [];
    }
  }

  async getMetrics(tenantId: string) {
    if (!tenantId) {
      return { totalRevenue: 0, pendingInvoices: 0, paidInvoices: 0, activeEmployees: 0, catalogItems: 0 };
    }
    if (!this.prisma.isConnected) {
      if (tenantId !== '30000000-0000-0000-0000-000000000001') {
        return { totalRevenue: 0, pendingInvoices: 0, paidInvoices: 0, activeEmployees: 0, catalogItems: 0 };
      }
      return {
        totalRevenue: 19300.0,
        pendingInvoices: 1,
        paidInvoices: 1,
        activeEmployees: 2,
        catalogItems: 2,
      };
    }

    try {
      const [invoices, employees, products] = await Promise.all([
        this.prisma.invoice.findMany({ where: { tenantId } }),
        this.prisma.employee.count({ where: { tenantId } }),
        this.prisma.product.count({ where: { tenantId } }),
      ]);

      const totalRevenue = invoices.reduce((sum, inv) => sum + Number(inv.totalAmount || 0), 0);
      const paidInvoices = invoices.filter((i) => i.status === 'PAID').length;
      const pendingInvoices = invoices.filter((i) => i.status !== 'PAID').length;

      return {
        totalRevenue,
        pendingInvoices,
        paidInvoices,
        activeEmployees: employees,
        catalogItems: products,
      };
    } catch (e: any) {
      this.logger.error(`Metrics error: ${e.message}`);
      return { totalRevenue: 0, pendingInvoices: 0, paidInvoices: 0, activeEmployees: 0, catalogItems: 0 };
    }
  }

  async markInvoicePaid(tenantId: string, invoiceIdentifier: string): Promise<any> {
    if (!this.prisma.isConnected) {
      return { id: `inv-${Date.now()}`, invoiceNumber: invoiceIdentifier, status: 'PAID', customer: { name: 'Client' }, updated: true };
    }
    const ident = (invoiceIdentifier || '').trim();
    const inv = await this.prisma.invoice.findFirst({
      where: {
        tenantId,
        OR: [
          { invoiceNumber: { equals: ident, mode: 'insensitive' } },
          { customer: { name: { contains: ident, mode: 'insensitive' } } },
        ],
      },
      include: { customer: true },
    });
    if (!inv) return null;

    return this.prisma.invoice.update({
      where: { id: inv.id },
      data: { status: 'PAID' },
      include: { customer: true },
    });
  }

  async recordTransaction(
    tenantId: string,
    data: { type: 'INCOME' | 'EXPENSE'; amount: number; category?: string; notes?: string },
  ) {
    if (!this.prisma.isConnected) {
      return { id: `tx-${Date.now()}`, tenantId, ...data, createdAt: new Date() };
    }
    return this.prisma.transaction.create({
      data: {
        tenantId,
        type: data.type,
        amount: Number(data.amount),
        category: data.category || 'GENERAL',
        notes: data.notes || null,
      },
    });
  }
}
