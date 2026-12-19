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
import {
  CreateTransactionCategoryDto,
  CreateTransactionDto,
  ListCategoriesQueryDto,
  ListTransactionsQueryDto,
  RejectTransactionDto,
  ReverseTransactionDto,
  UpdateTransactionDto,
} from './dto/transactions.dto';
import { TransactionsService } from './transactions.service';

@ApiTags('Financial Transactions')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Business-Id', required: true })
@Controller('transactions')
@UseGuards(BusinessMemberGuard, PermissionsGuard)
export class TransactionsController {
  constructor(
    private readonly transactionsService: TransactionsService,
    private readonly idempotencyService: IdempotencyService,
  ) {}

  @Get('categories')
  @RequirePermissions('transactions:read')
  @ApiOperation({ summary: 'List transaction categories' })
  listCategories(
    @CurrentBusiness() ctx: BusinessContext,
    @Query() query: ListCategoriesQueryDto,
  ) {
    return this.transactionsService.listCategories(ctx.businessId, query);
  }

  @Post('categories')
  @RequirePermissions('accounting:coa:manage')
  @ApiOperation({ summary: 'Create a custom transaction category mapped to a GL account' })
  createCategory(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateTransactionCategoryDto,
  ) {
    return this.transactionsService.createCategory(ctx.businessId, user.userId, dto);
  }

  @Get()
  @RequirePermissions('transactions:read')
  @ApiOperation({ summary: 'List paginated financial transactions' })
  listTransactions(
    @CurrentBusiness() ctx: BusinessContext,
    @Query() query: ListTransactionsQueryDto,
  ) {
    return this.transactionsService.listTransactions(ctx, query);
  }

  @Get(':id')
  @RequirePermissions('transactions:read')
  @ApiOperation({ summary: 'Get transaction details' })
  getTransaction(
    @CurrentBusiness() ctx: BusinessContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.transactionsService.getById(ctx, id);
  }

  @Post()
  @RequirePermissions('transactions:create')
  @ApiHeader({ name: 'Idempotency-Key', required: false })
  @ApiOperation({ summary: 'Create a draft or immediately posted financial transaction' })
  async createTransaction(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateTransactionDto,
    @Headers('idempotency-key') idempotencyKeyHeader: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (dto.postImmediately || idempotencyKeyHeader) {
      const key = this.idempotencyService.requireKey(idempotencyKeyHeader);
      const outcome = await this.idempotencyService.execute({
        businessId: ctx.businessId,
        endpoint: 'POST /transactions',
        key,
        payload: dto,
        successStatus: 201,
        handler: () => this.transactionsService.createTransaction(ctx, user.userId, dto),
      });
      res.status(outcome.status);
      if (outcome.replayed) res.setHeader('X-Idempotent-Replay', 'true');
      return outcome.body;
    }
    return this.transactionsService.createTransaction(ctx, user.userId, dto);
  }

  @Patch(':id')
  @RequirePermissions('transactions:create')
  @ApiOperation({ summary: 'Edit a draft transaction' })
  updateDraft(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTransactionDto,
  ) {
    return this.transactionsService.updateDraft(ctx, id, user.userId, dto);
  }

  @Post(':id/submit')
  @RequirePermissions('transactions:create')
  @ApiOperation({ summary: 'Submit draft transaction for approval review' })
  submit(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.transactionsService.submit(ctx, id, user.userId);
  }

  @Post(':id/approve')
  @RequirePermissions('transactions:approve')
  @ApiOperation({ summary: 'Approve a pending transaction' })
  approve(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.transactionsService.approve(ctx, id, user.userId);
  }

  @Post(':id/reject')
  @RequirePermissions('transactions:approve')
  @ApiOperation({ summary: 'Reject a pending transaction with reason' })
  reject(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectTransactionDto,
  ) {
    return this.transactionsService.reject(ctx, id, user.userId, dto);
  }

  @Post(':id/post')
  @RequirePermissions('transactions:post')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiOperation({ summary: 'Post transaction atomically into the double-entry GL' })
  async post(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('idempotency-key') idempotencyKeyHeader: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const key = this.idempotencyService.requireKey(idempotencyKeyHeader);
    const outcome = await this.idempotencyService.execute({
      businessId: ctx.businessId,
      endpoint: `POST /transactions/${id}/post`,
      key,
      payload: { id },
      successStatus: 201,
      handler: () => this.transactionsService.post(ctx, id, user.userId),
    });
    res.status(outcome.status);
    if (outcome.replayed) res.setHeader('X-Idempotent-Replay', 'true');
    return outcome.body;
  }

  @Post(':id/reverse')
  @RequirePermissions('transactions:reverse')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiOperation({ summary: 'Reverse a posted transaction via counter-journal entry' })
  async reverse(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReverseTransactionDto,
    @Headers('idempotency-key') idempotencyKeyHeader: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const key = this.idempotencyService.requireKey(idempotencyKeyHeader);
    const outcome = await this.idempotencyService.execute({
      businessId: ctx.businessId,
      endpoint: `POST /transactions/${id}/reverse`,
      key,
      payload: { id, ...dto },
      successStatus: 201,
      handler: () => this.transactionsService.reverse(ctx, id, user.userId, dto),
    });
    res.status(outcome.status);
    if (outcome.replayed) res.setHeader('X-Idempotent-Replay', 'true');
    return outcome.body;
  }
}
