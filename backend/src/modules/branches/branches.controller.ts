import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  AuthUser,
  BusinessContext,
  CurrentBusiness,
  CurrentUser,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { BusinessMemberGuard } from '../../common/guards/business-member.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { BranchesService } from './branches.service';
import { CreateBranchDto, UpdateBranchDto } from './dto/branch.dto';

@ApiTags('Branches')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Business-Id', required: true })
@UseGuards(BusinessMemberGuard, PermissionsGuard)
@Controller('branches')
export class BranchesController {
  constructor(private readonly branchesService: BranchesService) {}

  @Get()
  @RequirePermissions('branch:read')
  @ApiOperation({ summary: 'List branches accessible to the current user in this business' })
  async list(@CurrentBusiness() ctx: BusinessContext) {
    return this.branchesService.list(ctx);
  }

  @Post()
  @RequirePermissions('branch:manage')
  @ApiOperation({ summary: 'Create a new branch' })
  async create(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateBranchDto,
  ) {
    return this.branchesService.create(ctx, user.userId, dto);
  }

  @Patch(':id')
  @RequirePermissions('branch:manage')
  @ApiOperation({ summary: 'Update a branch' })
  async update(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateBranchDto,
  ) {
    return this.branchesService.update(ctx, id, user.userId, dto);
  }

  @Delete(':id')
  @RequirePermissions('branch:manage')
  @ApiOperation({ summary: 'Archive/soft-delete a non-headquarters branch' })
  async remove(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    await this.branchesService.softDelete(ctx, id, user.userId);
    return { message: 'Branch archived.' };
  }
}
