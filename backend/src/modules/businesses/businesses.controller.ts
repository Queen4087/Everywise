import {
  Body,
  Controller,
  DefaultValuePipe,
  Get,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  AuthUser,
  BusinessIdParam,
  CurrentUser,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { BusinessMemberGuard } from '../../common/guards/business-member.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { BusinessesService } from './businesses.service';
import {
  CreateBusinessDto,
  CreateTaxConfigDto,
  OnboardingStepDto,
  UpdateBusinessDto,
  UpdateTaxConfigDto,
} from './dto/business.dto';

@ApiTags('Businesses')
@ApiBearerAuth()
@Controller('businesses')
export class BusinessesController {
  constructor(private readonly businessesService: BusinessesService) {}

  @Get()
  @ApiOperation({ summary: 'List businesses the current user belongs to' })
  async list(@CurrentUser() user: AuthUser) {
    return this.businessesService.listForUser(user.userId);
  }

  @Post()
  @ApiOperation({ summary: 'Create a new business and assign creator as Business Owner' })
  async create(@CurrentUser() user: AuthUser, @Body() dto: CreateBusinessDto) {
    return this.businessesService.create(user.userId, dto);
  }

  @Get(':id')
  @BusinessIdParam('id')
  @UseGuards(BusinessMemberGuard, PermissionsGuard)
  @RequirePermissions('business:read')
  @ApiOperation({ summary: 'Get business details and settings' })
  async getOne(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.businessesService.getById(id);
  }

  @Patch(':id')
  @BusinessIdParam('id')
  @UseGuards(BusinessMemberGuard, PermissionsGuard)
  @RequirePermissions('business:manage')
  @ApiOperation({ summary: 'Update business profile and localization settings' })
  async update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateBusinessDto,
  ) {
    return this.businessesService.update(id, user.userId, dto);
  }

  @Post(':id/onboarding')
  @BusinessIdParam('id')
  @UseGuards(BusinessMemberGuard, PermissionsGuard)
  @RequirePermissions('business:manage')
  @ApiOperation({ summary: 'Save or skip an onboarding wizard step' })
  async onboarding(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: OnboardingStepDto,
  ) {
    return this.businessesService.saveOnboardingStep(id, user.userId, dto);
  }

  @Get(':id/tax-configs')
  @BusinessIdParam('id')
  @UseGuards(BusinessMemberGuard, PermissionsGuard)
  @RequirePermissions('tax:read')
  @ApiOperation({ summary: 'List business tax configurations' })
  async listTaxConfigs(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.businessesService.listTaxConfigs(id);
  }

  @Post(':id/tax-configs')
  @BusinessIdParam('id')
  @UseGuards(BusinessMemberGuard, PermissionsGuard)
  @RequirePermissions('tax:manage')
  @ApiOperation({ summary: 'Create effective-dated tax configuration' })
  async createTaxConfig(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateTaxConfigDto,
  ) {
    return this.businessesService.createTaxConfig(id, user.userId, dto);
  }

  @Patch(':id/tax-configs/:taxId')
  @BusinessIdParam('id')
  @UseGuards(BusinessMemberGuard, PermissionsGuard)
  @RequirePermissions('tax:manage')
  @ApiOperation({ summary: 'Update tax configuration' })
  async updateTaxConfig(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('taxId', new ParseUUIDPipe()) taxId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateTaxConfigDto,
  ) {
    return this.businessesService.updateTaxConfig(id, taxId, user.userId, dto);
  }

  @Get(':id/audit-logs')
  @BusinessIdParam('id')
  @UseGuards(BusinessMemberGuard, PermissionsGuard)
  @RequirePermissions('audit:read')
  @ApiOperation({ summary: 'List audit logs for this business' })
  async auditLogs(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('limit', new DefaultValuePipe(25), ParseIntPipe) limit: number,
  ) {
    return this.businessesService.listAuditLogs(id, page, limit);
  }
}
