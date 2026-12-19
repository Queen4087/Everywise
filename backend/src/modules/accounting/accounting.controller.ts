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
import { AccountingService } from './accounting.service';
import {
  CreateAccountDto,
  CreateJournalEntryDto,
  CreatePeriodDto,
  GeneralLedgerQueryDto,
  GenerateFiscalYearPeriodsDto,
  ListAccountsQueryDto,
  ListJournalEntriesQueryDto,
  ListPeriodsQueryDto,
  ReopenPeriodDto,
  ReverseJournalEntryDto,
  StatementSummaryQueryDto,
  TrialBalanceQueryDto,
  UpdateAccountDto,
} from './dto/accounting.dto';

@ApiTags('Accounting Engine')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Business-Id', required: true })
@Controller('accounting')
@UseGuards(BusinessMemberGuard, PermissionsGuard)
export class AccountingController {
  constructor(
    private readonly accountingService: AccountingService,
    private readonly idempotencyService: IdempotencyService,
  ) {}

  @Post('bootstrap')
  @RequirePermissions('accounting:coa:manage')
  @ApiOperation({ summary: 'Idempotently seed default CoA and current fiscal year periods' })
  bootstrap(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
  ) {
    return this.accountingService.bootstrapBusinessAccounting(ctx.businessId, user.userId);
  }

  // ---- Chart of Accounts ----

  @Get('accounts')
  @RequirePermissions('accounting:statements:read')
  @ApiOperation({ summary: 'List Chart of Accounts' })
  listAccounts(
    @CurrentBusiness() ctx: BusinessContext,
    @Query() query: ListAccountsQueryDto,
  ) {
    return this.accountingService.listAccounts(ctx.businessId, query);
  }

  @Post('accounts')
  @RequirePermissions('accounting:coa:manage')
  @ApiOperation({ summary: 'Create a custom GL account' })
  createAccount(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateAccountDto,
  ) {
    return this.accountingService.createAccount(ctx.businessId, user.userId, dto);
  }

  @Patch('accounts/:id')
  @RequirePermissions('accounting:coa:manage')
  @ApiOperation({ summary: 'Update a GL account' })
  updateAccount(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAccountDto,
  ) {
    return this.accountingService.updateAccount(ctx.businessId, id, user.userId, dto);
  }

  // ---- Accounting Periods ----

  @Get('periods')
  @RequirePermissions('accounting:statements:read')
  @ApiOperation({ summary: 'List accounting periods' })
  listPeriods(
    @CurrentBusiness() ctx: BusinessContext,
    @Query() query: ListPeriodsQueryDto,
  ) {
    return this.accountingService.listPeriods(ctx.businessId, query);
  }

  @Post('periods')
  @RequirePermissions('accounting:period:manage')
  @ApiOperation({ summary: 'Create a new accounting period' })
  createPeriod(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreatePeriodDto,
  ) {
    return this.accountingService.createPeriod(ctx.businessId, user.userId, dto);
  }

  @Post('periods/generate')
  @RequirePermissions('accounting:period:manage')
  @ApiOperation({ summary: 'Generate 12 monthly periods for a fiscal year' })
  generatePeriods(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Body() dto: GenerateFiscalYearPeriodsDto,
  ) {
    return this.accountingService.generateFiscalYearPeriods(ctx.businessId, user.userId, dto.year);
  }

  @Post('periods/:id/close')
  @RequirePermissions('accounting:period:manage')
  @ApiOperation({ summary: 'Close an open accounting period' })
  closePeriod(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.accountingService.closePeriod(ctx.businessId, id, user.userId);
  }

  @Post('periods/:id/reopen')
  @RequirePermissions('accounting:period:manage')
  @ApiOperation({ summary: 'Reopen a closed accounting period with an audit reason' })
  reopenPeriod(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReopenPeriodDto,
  ) {
    return this.accountingService.reopenPeriod(ctx.businessId, id, user.userId, dto);
  }

  // ---- Journal Entries ----

  @Get('journal-entries')
  @RequirePermissions('accounting:journal:create')
  @ApiOperation({ summary: 'List paginated journal entries' })
  listJournalEntries(
    @CurrentBusiness() ctx: BusinessContext,
    @Query() query: ListJournalEntriesQueryDto,
  ) {
    return this.accountingService.listJournalEntries(ctx, query);
  }

  @Get('journal-entries/:id')
  @RequirePermissions('accounting:journal:create')
  @ApiOperation({ summary: 'Get journal entry details and lines' })
  getJournalEntry(
    @CurrentBusiness() ctx: BusinessContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.accountingService.getJournalEntryById(ctx, id);
  }

  @Post('journal-entries')
  @RequirePermissions('accounting:journal:create')
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description: 'Required when postImmediately is true',
  })
  @ApiOperation({ summary: 'Create a draft or immediately posted balanced journal entry' })
  async createJournalEntry(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateJournalEntryDto,
    @Headers('idempotency-key') idempotencyKeyHeader: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (dto.postImmediately || idempotencyKeyHeader) {
      const key = this.idempotencyService.requireKey(idempotencyKeyHeader);
      const outcome = await this.idempotencyService.execute({
        businessId: ctx.businessId,
        endpoint: 'POST /accounting/journal-entries',
        key,
        payload: dto,
        successStatus: 201,
        handler: () => this.accountingService.createJournalEntry(ctx, user.userId, dto),
      });
      res.status(outcome.status);
      if (outcome.replayed) {
        res.setHeader('X-Idempotent-Replay', 'true');
      }
      return outcome.body;
    }

    return this.accountingService.createJournalEntry(ctx, user.userId, dto);
  }

  @Post('journal-entries/:id/post')
  @RequirePermissions('accounting:journal:post')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiOperation({ summary: 'Post a draft journal entry atomically' })
  async postJournalEntry(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('idempotency-key') idempotencyKeyHeader: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const key = this.idempotencyService.requireKey(idempotencyKeyHeader);
    const outcome = await this.idempotencyService.execute({
      businessId: ctx.businessId,
      endpoint: `POST /accounting/journal-entries/${id}/post`,
      key,
      payload: { id },
      successStatus: 201,
      handler: () => this.accountingService.postJournalEntry(ctx, user.userId, id),
    });
    res.status(outcome.status);
    if (outcome.replayed) {
      res.setHeader('X-Idempotent-Replay', 'true');
    }
    return outcome.body;
  }

  @Post('journal-entries/:id/reverse')
  @RequirePermissions('accounting:journal:reverse')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiOperation({ summary: 'Create an atomic reversal counter-entry for a posted entry' })
  async reverseJournalEntry(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReverseJournalEntryDto,
    @Headers('idempotency-key') idempotencyKeyHeader: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const key = this.idempotencyService.requireKey(idempotencyKeyHeader);
    const outcome = await this.idempotencyService.execute({
      businessId: ctx.businessId,
      endpoint: `POST /accounting/journal-entries/${id}/reverse`,
      key,
      payload: { id, ...dto },
      successStatus: 201,
      handler: () => this.accountingService.reverseJournalEntry(ctx, user.userId, id, dto),
    });
    res.status(outcome.status);
    if (outcome.replayed) {
      res.setHeader('X-Idempotent-Replay', 'true');
    }
    return outcome.body;
  }

  @Delete('journal-entries/:id')
  @RequirePermissions('accounting:journal:create')
  @ApiOperation({ summary: 'Delete a draft journal entry (posted entries are immutable)' })
  deleteDraftEntry(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.accountingService.deleteDraftEntry(ctx, user.userId, id);
  }

  // ---- Ledger, Trial Balance & Statement Foundation ----

  @Get('general-ledger')
  @RequirePermissions('accounting:statements:read')
  @ApiOperation({ summary: 'Query General Ledger lines and running balance for an account' })
  getGeneralLedger(
    @CurrentBusiness() ctx: BusinessContext,
    @Query() query: GeneralLedgerQueryDto,
  ) {
    return this.accountingService.getGeneralLedger(ctx, query);
  }

  @Get('trial-balance')
  @RequirePermissions('accounting:statements:read')
  @ApiOperation({ summary: 'Generate deterministic Trial Balance from posted GL entries' })
  getTrialBalance(
    @CurrentBusiness() ctx: BusinessContext,
    @Query() query: TrialBalanceQueryDto,
  ) {
    return this.accountingService.getTrialBalance(ctx, query);
  }

  @Get('statements/summary')
  @RequirePermissions('accounting:statements:read')
  @ApiOperation({ summary: 'Income Statement and Balance Sheet foundation summary' })
  getStatementSummary(
    @CurrentBusiness() ctx: BusinessContext,
    @Query() query: StatementSummaryQueryDto,
  ) {
    return this.accountingService.getStatementSummary(ctx, query);
  }
}
