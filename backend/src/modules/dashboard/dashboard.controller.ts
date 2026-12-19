import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { BusinessContext, CurrentBusiness } from '../../common/decorators/auth.decorators';
import { BusinessMemberGuard } from '../../common/guards/business-member.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { ReportDateRangeQueryDto } from '../reports/dto/reports.dto';
import { DashboardService } from './dashboard.service';

@ApiTags('Dashboard')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Business-Id', required: true })
@Controller('dashboard')
@UseGuards(BusinessMemberGuard, PermissionsGuard)
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get('overview')
  @ApiOperation({ summary: 'Live overview KPIs, monthly trend, expense breakdown, and recent activity tied to posted GL' })
  getOverview(
    @CurrentBusiness() ctx: BusinessContext,
    @Query() query: ReportDateRangeQueryDto,
  ) {
    return this.dashboardService.getOverview(ctx, query);
  }
}
