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
import { AcceptInvitationDto, CreateInvitationDto, UpdateMemberDto } from './dto/team.dto';
import { TeamService } from './team.service';

@ApiTags('Team')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Business-Id', required: true })
@UseGuards(BusinessMemberGuard, PermissionsGuard)
@Controller('team')
export class TeamController {
  constructor(private readonly teamService: TeamService) {}

  @Get('roles')
  @RequirePermissions('team:read')
  @ApiOperation({ summary: 'List available roles and permissions' })
  async listRoles(@CurrentBusiness() ctx: BusinessContext) {
    return this.teamService.listRoles(ctx.businessId);
  }

  @Get('members')
  @RequirePermissions('team:read')
  @ApiOperation({ summary: 'List team members and their roles/branches' })
  async listMembers(@CurrentBusiness() ctx: BusinessContext) {
    return this.teamService.listMembers(ctx.businessId);
  }

  @Patch('members/:memberId')
  @RequirePermissions('team:manage')
  @ApiOperation({ summary: 'Update team member role, branch scope, or status' })
  async updateMember(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Param('memberId', new ParseUUIDPipe()) memberId: string,
    @Body() dto: UpdateMemberDto,
  ) {
    return this.teamService.updateMember(ctx, memberId, user.userId, dto);
  }

  @Delete('members/:memberId')
  @RequirePermissions('team:manage')
  @ApiOperation({ summary: 'Remove a team member from the business' })
  async removeMember(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Param('memberId', new ParseUUIDPipe()) memberId: string,
  ) {
    await this.teamService.removeMember(ctx, memberId, user.userId);
    return { message: 'Team member removed.' };
  }
}

@ApiTags('Invitations')
@ApiBearerAuth()
@Controller('invitations')
export class InvitationsController {
  constructor(private readonly teamService: TeamService) {}

  @Get()
  @ApiHeader({ name: 'X-Business-Id', required: true })
  @UseGuards(BusinessMemberGuard, PermissionsGuard)
  @RequirePermissions('team:read')
  @ApiOperation({ summary: 'List invitations for the business' })
  async list(@CurrentBusiness() ctx: BusinessContext) {
    return this.teamService.listInvitations(ctx.businessId);
  }

  @Post()
  @ApiHeader({ name: 'X-Business-Id', required: true })
  @UseGuards(BusinessMemberGuard, PermissionsGuard)
  @RequirePermissions('team:manage')
  @ApiOperation({ summary: 'Create a role- and branch-scoped team invitation' })
  async create(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateInvitationDto,
  ) {
    return this.teamService.createInvitation(ctx, user.userId, dto);
  }

  @Delete(':id')
  @ApiHeader({ name: 'X-Business-Id', required: true })
  @UseGuards(BusinessMemberGuard, PermissionsGuard)
  @RequirePermissions('team:manage')
  @ApiOperation({ summary: 'Revoke a pending invitation' })
  async revoke(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    await this.teamService.revokeInvitation(ctx, id, user.userId);
    return { message: 'Invitation revoked.' };
  }

  @Post('accept')
  @ApiOperation({ summary: 'Accept a business invitation for the authenticated user' })
  async accept(@CurrentUser() user: AuthUser, @Body() dto: AcceptInvitationDto) {
    return this.teamService.acceptInvitation(user, dto);
  }
}
