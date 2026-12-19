import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import {
  AuthUser,
  BusinessContext,
  CurrentBusiness,
  CurrentUser,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { BusinessMemberGuard } from '../../common/guards/business-member.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { AiService } from './ai.service';
import {
  CreateConversationDto,
  MessageFeedbackDto,
  RefreshForecastDto,
  ScanAnomaliesDto,
  SendAiMessageDto,
  UpdateAnomalyStatusDto,
} from './dto/ai.dto';

@ApiTags('Everwise AI Assistant, Insights & ML Forecasting')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Business-Id', required: true })
@Controller()
@UseGuards(BusinessMemberGuard, PermissionsGuard)
export class AiController {
  constructor(private readonly aiService: AiService) {}

  // ---- Controlled AI Tool Layer (strictly RBAC + branch-scoped, logged to ai_analysis_logs) ----
  @Get('ai/tools/financial-summary')
  @RequirePermissions('ai:assistant:query')
  getFinancialSummaryTool(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Query('branchId') branchId?: string,
  ) {
    return this.aiService.executeFinancialSummaryTool(ctx, user.userId, null, branchId);
  }

  @Get('ai/tools/low-stock-alerts')
  @RequirePermissions('ai:assistant:query')
  getLowStockAlertsTool(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Query('branchId') branchId?: string,
  ) {
    return this.aiService.executeInventoryAlertsTool(ctx, user.userId, null, branchId);
  }

  @Get('ai/tools/expense-report')
  @RequirePermissions('ai:assistant:query')
  getExpenseReportTool(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Query('branchId') branchId?: string,
  ) {
    return this.aiService.executeExpenseReportTool(ctx, user.userId, null, branchId);
  }

  // ---- Conversations ----
  @Get('ai/conversations')
  @RequirePermissions('ai:assistant:query')
  listConversations(@CurrentBusiness() ctx: BusinessContext, @CurrentUser() user: AuthUser) {
    return this.aiService.listConversations(ctx, user.userId);
  }

  @Post('ai/conversations')
  @RequirePermissions('ai:assistant:query')
  createConversation(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateConversationDto,
  ) {
    return this.aiService.createConversation(ctx, user.userId, dto);
  }

  @Get('ai/conversations/:id')
  @RequirePermissions('ai:assistant:query')
  getConversation(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.aiService.getConversation(ctx, user.userId, id);
  }

  @Delete('ai/conversations/:id')
  @RequirePermissions('ai:assistant:query')
  deleteConversation(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.aiService.deleteConversation(ctx, user.userId, id);
  }

  @Post('ai/conversations/:id/messages')
  @RequirePermissions('ai:assistant:query')
  sendMessage(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SendAiMessageDto,
  ) {
    return this.aiService.askQuestion(ctx, user.userId, id, dto.message);
  }

  @Post('ai/messages/:messageId/feedback')
  @RequirePermissions('ai:assistant:query')
  submitFeedback(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Param('messageId', ParseUUIDPipe) messageId: string,
    @Body() dto: MessageFeedbackDto,
  ) {
    return this.aiService.submitFeedback(ctx, user.userId, messageId, dto);
  }

  // ---- Insights ----
  @Get('insights')
  @RequirePermissions('ai:forecasts:read')
  listInsights(@CurrentBusiness() ctx: BusinessContext, @Query('branchId') branchId?: string) {
    return this.aiService.listInsights(ctx, branchId);
  }

  @Post('insights/:id/dismiss')
  @RequirePermissions('ai:forecasts:read')
  dismissInsight(@CurrentBusiness() ctx: BusinessContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.aiService.dismissInsight(ctx, id);
  }

  // ---- Forecasting & Anomalies ----
  @Get('forecasting/sales')
  @RequirePermissions('ai:forecasts:read')
  getSalesForecasts(@CurrentBusiness() ctx: BusinessContext, @Query('branchId') branchId?: string) {
    return this.aiService.getForecasts(ctx, 'SALES', branchId);
  }

  @Get('forecasting/cash-flow')
  @RequirePermissions('ai:forecasts:read')
  getCashFlowForecasts(@CurrentBusiness() ctx: BusinessContext, @Query('branchId') branchId?: string) {
    return this.aiService.getForecasts(ctx, 'CASH_FLOW', branchId);
  }

  @Get('forecasting/replenishment')
  @RequirePermissions('ai:forecasts:read')
  getReplenishmentForecast(
    @CurrentBusiness() ctx: BusinessContext,
    @Query('branchId') branchId?: string,
    @Query('coverDays') coverDays?: string,
  ) {
    const parsedDays = coverDays ? Number(coverDays) : 30;
    const safeCoverDays = Number.isFinite(parsedDays) ? Math.min(180, Math.max(7, Math.round(parsedDays))) : 30;
    return this.aiService.getReplenishmentForecast(ctx, branchId, safeCoverDays);
  }

  @Post('forecasting/refresh')
  @RequirePermissions('ai:forecasts:read')
  refreshForecast(@CurrentBusiness() ctx: BusinessContext, @Body() dto: RefreshForecastDto) {
    return this.aiService.refreshForecast(ctx, dto);
  }

  @Get('anomalies')
  @RequirePermissions('ai:anomalies:manage')
  listAnomalies(@CurrentBusiness() ctx: BusinessContext) {
    return this.aiService.listAnomalies(ctx);
  }

  @Post('anomalies/scan')
  @RequirePermissions('ai:anomalies:manage')
  scanAnomalies(@CurrentBusiness() ctx: BusinessContext, @Body() dto: ScanAnomaliesDto) {
    return this.aiService.scanAnomalies(ctx, dto.zThreshold, dto.branchId);
  }

  @Patch('anomalies/:id')
  @RequirePermissions('ai:anomalies:manage')
  updateAnomaly(
    @CurrentBusiness() ctx: BusinessContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAnomalyStatusDto,
  ) {
    return this.aiService.updateAnomalyStatus(ctx, id, dto.status);
  }
}
