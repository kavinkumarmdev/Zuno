import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { NeonPrismaService } from '../database/neon-prisma.service';

@Injectable()
export class InventoryService {
  private readonly logger = new Logger(InventoryService.name);
  private readonly memoryProducts = new Map<string, any[]>();

  constructor(private readonly prisma: NeonPrismaService) {}

  private getMemoryTenantProducts(tenantId: string) {
    if (!this.memoryProducts.has(tenantId)) {
      if (tenantId === '30000000-0000-0000-0000-000000000001') {
        this.memoryProducts.set(tenantId, [
          {
            id: 'prod-demo-1',
            tenantId,
            sku: 'LAP-THINK-X1',
            name: 'ThinkPad Carbon X1 Ultrabook',
            quantity: 28,
            minStockAlert: 5,
            unitPrice: 1450.0,
            costPrice: 1100.0,
            unit: 'PCS',
            status: 'IN_STOCK',
            category: { name: 'Electronics' },
          },
          {
            id: 'prod-demo-2',
            tenantId,
            sku: 'DISP-4K-27',
            name: '27-inch 4K IPS Developer Monitor',
            quantity: 4,
            minStockAlert: 10,
            unitPrice: 420.0,
            costPrice: 310.0,
            unit: 'PCS',
            status: 'LOW_STOCK',
            category: { name: 'Displays' },
          },
        ]);
      } else {
        this.memoryProducts.set(tenantId, []);
      }
    }
    return this.memoryProducts.get(tenantId)!;
  }

  async getProducts(tenantId: string) {
    if (!tenantId) return [];
    if (!this.prisma.isConnected) {
      return this.getMemoryTenantProducts(tenantId);
    }

    try {
      return await this.prisma.product.findMany({
        where: { tenantId },
        include: { category: true },
        orderBy: { createdAt: 'desc' },
      });
    } catch (e: any) {
      this.logger.error(`Error fetching products: ${e.message}`);
      return [];
    }
  }

  async createProduct(data: any, tenantId: string) {
    const sku = data.sku || `${(data.name || 'PRD').substring(0, 3).toUpperCase()}-${Date.now().toString().slice(-4)}`;
    const unitPrice = Number(data.unitPrice) || 100;
    const quantity = Number(data.quantity) || 0;
    const minStockAlert = data.minStockAlert ? Number(data.minStockAlert) : 5;
    const status = quantity === 0 ? 'OUT_OF_STOCK' : quantity <= minStockAlert ? 'LOW_STOCK' : 'IN_STOCK';

    if (!this.prisma.isConnected) {
      const item = {
        id: `prod-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        tenantId,
        sku,
        name: data.name,
        unitPrice,
        costPrice: data.costPrice ? Number(data.costPrice) : unitPrice * 0.7,
        quantity,
        minStockAlert,
        unit: data.unit || 'PCS',
        status,
        category: { name: data.categoryName || 'General' },
      };
      this.getMemoryTenantProducts(tenantId).unshift(item);
      return item;
    }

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

    let categoryId: string | null = null;
    if (data.categoryName) {
      let cat = await this.prisma.category.findFirst({
        where: { tenantId, name: { equals: data.categoryName, mode: 'insensitive' } },
      });
      if (!cat) {
        cat = await this.prisma.category.create({
          data: { tenantId, name: data.categoryName },
        });
      }
      categoryId = cat.id;
    }

    return this.prisma.product.create({
      data: {
        tenantId,
        categoryId,
        sku,
        name: data.name,
        unitPrice,
        costPrice: data.costPrice ? Number(data.costPrice) : unitPrice * 0.7,
        quantity,
        minStockAlert,
        unit: data.unit || 'PCS',
        status,
      },
    });
  }

  async adjustStock(productId: string, quantity: number, type: string, notes: string | undefined, tenantId: string) {
    if (!this.prisma.isConnected) {
      const list = this.getMemoryTenantProducts(tenantId);
      const prod = list.find((p) => p.id === productId);
      if (!prod) throw new NotFoundException('Product not found in this tenant');
      prod.quantity = type === 'IN' ? prod.quantity + quantity : Math.max(0, prod.quantity - quantity);
      prod.status = prod.quantity === 0 ? 'OUT_OF_STOCK' : prod.quantity <= prod.minStockAlert ? 'LOW_STOCK' : 'IN_STOCK';
      return prod;
    }

    // Strict tenant ownership check
    const product = await this.prisma.product.findFirst({
      where: { id: productId, tenantId },
    });
    if (!product) throw new NotFoundException('Product not found in this tenant');

    const newQty = type === 'IN' ? product.quantity + quantity : Math.max(0, product.quantity - quantity);

    const updated = await this.prisma.product.update({
      where: { id: product.id },
      data: {
        quantity: newQty,
        status: newQty === 0 ? 'OUT_OF_STOCK' : newQty <= product.minStockAlert ? 'LOW_STOCK' : 'IN_STOCK',
      },
    });

    await this.prisma.stockMovement.create({
      data: {
        tenantId,
        productId: product.id,
        type,
        quantity,
        notes: notes || 'Manual stock adjustment',
      },
    });

    return updated;
  }
}
