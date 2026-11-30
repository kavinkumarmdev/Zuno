import { Injectable, NotFoundException } from '@nestjs/common';
import { NeonPrismaService } from '../database/neon-prisma.service';

@Injectable()
export class TenantsService {
  constructor(private readonly prisma: NeonPrismaService) {}

  async getTenantById(tenantId: string) {
    if (!this.prisma.isConnected) {
      return {
        tenant: {
          id: tenantId,
          code: 'KAVIN-CORP',
          name: 'Kavin Global Enterprises Ltd',
          plan: 'PRO_SAAS',
          status: 'ACTIVE',
        },
        usersCount: 1,
      };
    }

    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      include: {
        _count: {
          select: { users: true, employees: true, products: true, invoices: true },
        },
      },
    });
    if (!tenant) throw new NotFoundException('Tenant not found');

    return { tenant };
  }

  async updateTenant(tenantId: string, data: { tenantName?: string }) {
    if (!this.prisma.isConnected) {
      return { id: tenantId, name: data.tenantName || 'Updated Tenant' };
    }
    return this.prisma.tenant.update({
      where: { id: tenantId },
      data: {
        ...(data.tenantName ? { name: data.tenantName } : {}),
      },
    });
  }
}
