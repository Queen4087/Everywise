import {
  Body,
  Controller,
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
import { CashFlowService } from './cash-flow.service';
import {
  CashFlowSummaryQueryDto,
  CreateFinancialAccountDto,
  CreatePaymentMethodDto,
  CreateReconciliationDto,
  CreateTransferDto,
  UpdateFinancialAccountDto,
} from './dto/cash-flow.dto';

@ApiTags('Cash Flow & Reconciliations')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Business-Id', required: true })
@Controller('cash-flow')
@UseGuards(BusinessMemberGuard, PermissionsGuard)
export class CashFlowController {
  constructor(
    private readonly cashFlowService: CashFlowService,
    private readonly idempotencyService: IdempotencyService,
  ) {}

  @Post('bootstrap')
  @RequirePermissions('cash:accounts:manage')
  @ApiOperation({ summary: 'Idempotently seed default categories, financial accounts, and payment methods' })
  bootstrap(@CurrentBusiness() ctx: BusinessContext, @CurrentUser() user: AuthUser) {
    return this.cashFlowService.bootstrap(ctx.businessId, user.userId);
  }

  @Get('accounts')
  @RequirePermissions('transactions:read')
  @ApiOperation({ summary: 'List cash, bank, and mobile-money accounts with sub-ledger balances' })
  listAccounts(@CurrentBusiness() ctx: BusinessContext) {
    return this.cashFlowService.listFinancialAccounts(ctx);
  }

  @Post('accounts')
  @RequirePermissions('cash:accounts:manage')
  createAccount(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateFinancialAccountDto,
  ) {
    return this.cashFlowService.createFinancialAccount(ctx, user.userId, dto);
  }

  @Patch('accounts/:id')
  @RequirePermissions('cash:accounts:manage')
  updateAccount(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateFinancialAccountDto,
  ) {
    return this.cashFlowService.updateFinancialAccount(ctx, id, user.userId, dto);
  }

  @Get('payment-methods')
  @RequirePermissions('transactions:read')
  listPaymentMethods(@CurrentBusiness() ctx: BusinessContext) {
    return this.cashFlowService.listPaymentMethods(ctx);
  }

  @Post('payment-methods')
  @RequirePermissions('cash:accounts:manage')
  createPaymentMethod(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreatePaymentMethodDto,
  ) {
    return this.cashFlowService.createPaymentMethod(ctx, user.userId, dto);
  }

  @Post('transfers')
  @RequirePermissions('transactions:post')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiOperation({ summary: 'Record and post an internal transfer between financial accounts' })
  async createTransfer(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateTransferDto,
    @Headers('idempotency-key') idempotencyKeyHeader: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const key = this.idempotencyService.requireKey(idempotencyKeyHeader);
    const outcome = await this.idempotencyService.execute({
      businessId: ctx.businessId,
      endpoint: 'POST /cash-flow/transfers',
      key,
      payload: dto,
      successStatus: 201,
      handler: () => this.cashFlowService.createTransfer(ctx, user.userId, dto),
    });
    res.status(outcome.status);
    if (outcome.replayed) res.setHeader('X-Idempotent-Replay', 'true');
    return outcome.body;
  }

  @Get('reconciliations')
  @RequirePermissions('cash:reconcile')
  listReconciliations(@CurrentBusiness() ctx: BusinessContext) {
    return this.cashFlowService.listReconciliations(ctx);
  }

  @Post('reconciliations')
  @RequirePermissions('cash:reconcile')
  createReconciliation(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateReconciliationDto,
  ) {
    return this.cashFlowService.createReconciliation(ctx, user.userId, dto);
  }

  @Post('reconciliations/:id/complete')
  @RequirePermissions('cash:reconcile')
  completeReconciliation(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.cashFlowService.completeReconciliation(ctx, id, user.userId);
  }

  @Get('summary')
  @RequirePermissions('transactions:read')
  @ApiOperation({ summary: 'GL-backed cash inflows, outflows, and liquid account balances' })
  getSummary(
    @CurrentBusiness() ctx: BusinessContext,
    @Query() query: CashFlowSummaryQueryDto,
  ) {
    return this.cashFlowService.getSummary(ctx, query);
  }
}
