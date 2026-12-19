import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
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
import { CommerceService } from './commerce.service';
import {
  AgingQueryDto,
  CreatePartyDto,
  CreatePurchaseDto,
  CreateSaleDto,
  RecordPartyPaymentDto,
} from './dto/commerce.dto';

@ApiTags('Sales, Purchases, Customers, Suppliers & AR/AP')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Business-Id', required: true })
@Controller()
@UseGuards(BusinessMemberGuard, PermissionsGuard)
export class CommerceController {
  constructor(
    private readonly commerceService: CommerceService,
    private readonly idempotencyService: IdempotencyService,
  ) {}

  // ---- Customers ----
  @Get('customers')
  @RequirePermissions('customers:read_balance')
  listCustomers(@CurrentBusiness() ctx: BusinessContext) {
    return this.commerceService.listCustomers(ctx.businessId);
  }

  @Post('customers')
  @RequirePermissions('customers:manage')
  createCustomer(@CurrentBusiness() ctx: BusinessContext, @Body() dto: CreatePartyDto) {
    return this.commerceService.createCustomer(ctx.businessId, dto);
  }

  @Get('customers/:id/statement')
  @RequirePermissions('customers:read_balance')
  getCustomerStatement(
    @CurrentBusiness() ctx: BusinessContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.commerceService.getCustomerStatement(ctx.businessId, id);
  }

  @Post('customers/:id/payments')
  @RequirePermissions('sales:create')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  async recordCustomerPayment(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RecordPartyPaymentDto,
    @Headers('idempotency-key') keyHeader: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const key = this.idempotencyService.requireKey(keyHeader);
    const outcome = await this.idempotencyService.execute({
      businessId: ctx.businessId,
      endpoint: `POST /customers/${id}/payments`,
      key,
      payload: dto,
      successStatus: 201,
      handler: () => this.commerceService.recordCustomerPayment(ctx, user.userId, id, dto),
    });
    res.status(outcome.status);
    if (outcome.replayed) res.setHeader('X-Idempotent-Replay', 'true');
    return outcome.body;
  }

  // ---- Suppliers ----
  @Get('suppliers')
  @RequirePermissions('suppliers:manage')
  listSuppliers(@CurrentBusiness() ctx: BusinessContext) {
    return this.commerceService.listSuppliers(ctx.businessId);
  }

  @Post('suppliers')
  @RequirePermissions('suppliers:manage')
  createSupplier(@CurrentBusiness() ctx: BusinessContext, @Body() dto: CreatePartyDto) {
    return this.commerceService.createSupplier(ctx.businessId, dto);
  }

  @Get('suppliers/:id/statement')
  @RequirePermissions('suppliers:manage')
  getSupplierStatement(
    @CurrentBusiness() ctx: BusinessContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.commerceService.getSupplierStatement(ctx.businessId, id);
  }

  @Post('suppliers/:id/payments')
  @RequirePermissions('purchases:create')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  async recordSupplierPayment(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RecordPartyPaymentDto,
    @Headers('idempotency-key') keyHeader: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const key = this.idempotencyService.requireKey(keyHeader);
    const outcome = await this.idempotencyService.execute({
      businessId: ctx.businessId,
      endpoint: `POST /suppliers/${id}/payments`,
      key,
      payload: dto,
      successStatus: 201,
      handler: () => this.commerceService.recordSupplierPayment(ctx, user.userId, id, dto),
    });
    res.status(outcome.status);
    if (outcome.replayed) res.setHeader('X-Idempotent-Replay', 'true');
    return outcome.body;
  }

  // ---- Sales ----
  @Get('sales')
  @RequirePermissions('sales:read')
  listSales(@CurrentBusiness() ctx: BusinessContext, @Query('branchId') branchId?: string) {
    return this.commerceService.listSales(ctx, branchId);
  }

  @Post('sales')
  @RequirePermissions('sales:create')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiOperation({ summary: 'Record sale with atomic FIFO COGS & GL posting (unpaid credit stays AR)' })
  async createSale(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateSaleDto,
    @Headers('idempotency-key') keyHeader: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const key = this.idempotencyService.requireKey(keyHeader);
    const outcome = await this.idempotencyService.execute({
      businessId: ctx.businessId,
      endpoint: 'POST /sales',
      key,
      payload: dto,
      successStatus: 201,
      handler: () => this.commerceService.createSale(ctx, user.userId, dto),
    });
    res.status(outcome.status);
    if (outcome.replayed) res.setHeader('X-Idempotent-Replay', 'true');
    return outcome.body;
  }

  // ---- Purchases ----
  @Get('purchases')
  @RequirePermissions('purchases:read')
  listPurchases(@CurrentBusiness() ctx: BusinessContext, @Query('branchId') branchId?: string) {
    return this.commerceService.listPurchases(ctx, branchId);
  }

  @Post('purchases')
  @RequirePermissions('purchases:create')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiOperation({ summary: 'Record purchase creating FIFO inventory layers & balanced GL entry' })
  async createPurchase(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreatePurchaseDto,
    @Headers('idempotency-key') keyHeader: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const key = this.idempotencyService.requireKey(keyHeader);
    const outcome = await this.idempotencyService.execute({
      businessId: ctx.businessId,
      endpoint: 'POST /purchases',
      key,
      payload: dto,
      successStatus: 201,
      handler: () => this.commerceService.createPurchase(ctx, user.userId, dto),
    });
    res.status(outcome.status);
    if (outcome.replayed) res.setHeader('X-Idempotent-Replay', 'true');
    return outcome.body;
  }

  // ---- AR/AP Aging ----
  @Get('invoices/aging')
  @RequirePermissions('customers:read_balance')
  @ApiOperation({ summary: 'AR or AP aging buckets (0-30, 31-60, 61-90, 90+)' })
  getAging(@CurrentBusiness() ctx: BusinessContext, @Query() query: AgingQueryDto) {
    return this.commerceService.getInvoiceAging(ctx, query);
  }
}
