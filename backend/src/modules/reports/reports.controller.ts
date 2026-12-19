import { Body, Controller, Get, Post, Query, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import {
  BusinessContext,
  CurrentBusiness,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { BusinessMemberGuard } from '../../common/guards/business-member.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import {
  BalanceSheetQueryDto,
  ExportReportDto,
  ReportDateRangeQueryDto,
} from './dto/reports.dto';
import { ReportsService } from './reports.service';

@ApiTags('Financial Reports & Exports')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Business-Id', required: true })
@Controller('reports')
@UseGuards(BusinessMemberGuard, PermissionsGuard)
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('income-statement')
  @RequirePermissions('reports:read')
  @ApiOperation({ summary: 'Income Statement (Profit & Loss) derived from posted GL' })
  getIncomeStatement(
    @CurrentBusiness() ctx: BusinessContext,
    @Query() query: ReportDateRangeQueryDto,
  ) {
    return this.reportsService.getIncomeStatement(ctx, query);
  }

  @Get('balance-sheet')
  @RequirePermissions('reports:read')
  @ApiOperation({ summary: 'Balance Sheet derived from posted GL' })
  getBalanceSheet(
    @CurrentBusiness() ctx: BusinessContext,
    @Query() query: BalanceSheetQueryDto,
  ) {
    return this.reportsService.getBalanceSheet(ctx, query);
  }

  @Get('cash-flow-statement')
  @RequirePermissions('reports:read')
  @ApiOperation({ summary: 'Cash Flow Statement (Operating, Investing, Financing)' })
  getCashFlowStatement(
    @CurrentBusiness() ctx: BusinessContext,
    @Query() query: ReportDateRangeQueryDto,
  ) {
    return this.reportsService.getCashFlowStatement(ctx, query);
  }

  @Get('expenses')
  @RequirePermissions('reports:read')
  @ApiOperation({ summary: 'Expense breakdown report by account' })
  getExpenses(
    @CurrentBusiness() ctx: BusinessContext,
    @Query() query: ReportDateRangeQueryDto,
  ) {
    return this.reportsService.getExpenseReport(ctx, query);
  }

  @Get('tax-summary')
  @RequirePermissions('reports:read')
  @ApiOperation({ summary: 'VAT & Withholding Tax summary report' })
  getTaxSummary(
    @CurrentBusiness() ctx: BusinessContext,
    @Query() query: ReportDateRangeQueryDto,
  ) {
    return this.reportsService.getTaxSummary(ctx, query);
  }

  @Post('export')
  @RequirePermissions('reports:export')
  @ApiOperation({ summary: 'Export financial report as CSV, XLSX, or PDF' })
  async exportReport(
    @CurrentBusiness() ctx: BusinessContext,
    @Body() dto: ExportReportDto,
    @Res() res: Response,
  ) {
    const file = await this.reportsService.exportReport(ctx, dto);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.send(file.buffer);
  }
}
