import { Controller, Get, Post, Body, Param } from '@nestjs/common';
import { InventoryService } from './inventory.service';
import { RequirePermission } from '../common/decorators/require-permission.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtPayload } from '@zuno/shared-types';

@Controller('inventory')
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Get('products')
  @RequirePermission('inventory:read')
  async listProducts(@CurrentUser() user: JwtPayload) {
    return this.inventoryService.getProducts(user.tenantId);
  }

  @Post('products')
  @RequirePermission('inventory:write')
  async addProduct(@Body() data: any, @CurrentUser() user: JwtPayload) {
    return this.inventoryService.createProduct(data, user.tenantId);
  }

  @Post('products/:id/adjust')
  @RequirePermission('inventory:write')
  async adjustStock(
    @Param('id') id: string,
    @Body() body: { quantity: number; type: string; notes?: string },
    @CurrentUser() user: JwtPayload,
  ) {
    return this.inventoryService.adjustStock(
      id,
      body.quantity,
      body.type,
      body.notes,
      user.tenantId,
    );
  }
}
