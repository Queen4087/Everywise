import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import {
  AuthUser,
  BusinessContext,
  CurrentBusiness,
  CurrentUser,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { BusinessMemberGuard } from '../../common/guards/business-member.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import {
  CreateProductCategoryDto,
  CreateProductDto,
  CreateStockTransferDto,
  ImportProductsCsvDto,
  StockAdjustmentDto,
  UpdateProductDto,
} from './dto/inventory.dto';
import { InventoryService } from './inventory.service';

@ApiTags('Products & Inventory (FIFO)')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Business-Id', required: true })
@Controller()
@UseGuards(BusinessMemberGuard, PermissionsGuard)
export class InventoryController {
  constructor(
    private readonly inventoryService: InventoryService,
    private readonly idempotencyService: IdempotencyService,
  ) {}

  @Get('products/categories')
  listCategories(@CurrentBusiness() ctx: BusinessContext) {
    return this.inventoryService.listCategories(ctx.businessId);
  }

  @Post('products/categories')
  @RequirePermissions('inventory:products:manage')
  createCategory(@CurrentBusiness() ctx: BusinessContext, @Body() dto: CreateProductCategoryDto) {
    return this.inventoryService.createCategory(ctx.businessId, dto);
  }

  @Get('products')
  listProducts(@CurrentBusiness() ctx: BusinessContext, @Query('search') search?: string) {
    return this.inventoryService.listProducts(ctx.businessId, search);
  }

  @Post('products')
  @RequirePermissions('inventory:products:manage')
  createProduct(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateProductDto,
  ) {
    return this.inventoryService.createProduct(ctx.businessId, user.userId, dto);
  }

  @Post('products/import')
  @RequirePermissions('inventory:products:manage')
  @ApiOperation({ summary: 'Bulk import products from CSV with dryRun preview validation' })
  importProductsCsv(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Body() dto: ImportProductsCsvDto,
  ) {
    return this.inventoryService.importProductsCsv(ctx.businessId, user.userId, dto);
  }

  @Patch('products/:id')
  @RequirePermissions('inventory:products:manage')
  updateProduct(
    @CurrentBusiness() ctx: BusinessContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProductDto,
  ) {
    return this.inventoryService.updateProduct(ctx.businessId, id, dto);
  }

  @Delete('products/:id')
  @RequirePermissions('inventory:products:manage')
  deleteProduct(@CurrentBusiness() ctx: BusinessContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.inventoryService.deleteProduct(ctx.businessId, id);
  }

  @Get('inventory/balances')
  getBalances(@CurrentBusiness() ctx: BusinessContext, @Query('branchId') branchId?: string) {
    return this.inventoryService.getBalances(ctx, branchId);
  }

  @Get('inventory/alerts')
  getAlerts(@CurrentBusiness() ctx: BusinessContext, @Query('branchId') branchId?: string) {
    return this.inventoryService.getAlerts(ctx, branchId);
  }

  @Get('inventory/movements')
  getMovements(
    @CurrentBusiness() ctx: BusinessContext,
    @Query('branchId') branchId?: string,
    @Query('productId') productId?: string,
  ) {
    return this.inventoryService.getMovements(ctx, branchId, productId);
  }

  @Post('inventory/adjustments')
  @RequirePermissions('inventory:adjust')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiOperation({ summary: 'Adjust inventory stock (opening/gain/loss/damage) with GL posting' })
  async adjustStock(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Body() dto: StockAdjustmentDto,
    @Headers('idempotency-key') keyHeader: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const key = this.idempotencyService.requireKey(keyHeader);
    const outcome = await this.idempotencyService.execute({
      businessId: ctx.businessId,
      endpoint: 'POST /inventory/adjustments',
      key,
      payload: dto,
      successStatus: 201,
      handler: () => this.inventoryService.adjustStock(ctx, user.userId, dto),
    });
    res.status(outcome.status);
    if (outcome.replayed) res.setHeader('X-Idempotent-Replay', 'true');
    return outcome.body;
  }

  @Post('inventory/transfers')
  @RequirePermissions('inventory:movements:manage')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiOperation({ summary: 'Inter-branch FIFO stock transfer via 1400 Inter-Branch Clearing' })
  async createTransfer(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateStockTransferDto,
    @Headers('idempotency-key') keyHeader: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const key = this.idempotencyService.requireKey(keyHeader);
    const outcome = await this.idempotencyService.execute({
      businessId: ctx.businessId,
      endpoint: 'POST /inventory/transfers',
      key,
      payload: dto,
      successStatus: 201,
      handler: () => this.inventoryService.createTransfer(ctx, user.userId, dto),
    });
    res.status(outcome.status);
    if (outcome.replayed) res.setHeader('X-Idempotent-Replay', 'true');
    return outcome.body;
  }
}
