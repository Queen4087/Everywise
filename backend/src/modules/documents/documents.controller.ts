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
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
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
  ConfirmDocumentDto,
  UpdateExtractionDto,
  UploadDocumentDto,
} from './dto/documents.dto';
import { DocumentsService, UploadedDocumentFile } from './documents.service';
import { MAX_DOCUMENT_BYTES } from './documents.utils';

@ApiTags('Documents & AI Receipt Scanner')
@ApiBearerAuth()
@ApiHeader({ name: 'X-Business-Id', required: true })
@Controller('documents')
@UseGuards(BusinessMemberGuard, PermissionsGuard)
export class DocumentsController {
  constructor(
    private readonly documentsService: DocumentsService,
    private readonly idempotencyService: IdempotencyService,
  ) {}

  @Post('upload')
  @RequirePermissions('documents:upload')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_DOCUMENT_BYTES } }))
  @ApiOperation({ summary: 'Securely upload receipt/invoice (magic-byte check) and extract fields' })
  upload(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Body() dto: UploadDocumentDto,
    @UploadedFile() file: UploadedDocumentFile,
  ) {
    return this.documentsService.upload(
      ctx,
      user.userId,
      dto.branchId,
      dto.documentType ?? 'RECEIPT',
      file,
    );
  }

  @Get()
  @RequirePermissions('documents:upload')
  list(@CurrentBusiness() ctx: BusinessContext, @Query('branchId') branchId?: string) {
    return this.documentsService.list(ctx, branchId);
  }

  @Get(':id')
  @RequirePermissions('documents:upload')
  getById(@CurrentBusiness() ctx: BusinessContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.documentsService.getById(ctx, id);
  }

  @Get(':id/preview')
  @RequirePermissions('documents:upload')
  async preview(
    @CurrentBusiness() ctx: BusinessContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ) {
    const file = await this.documentsService.getPreviewStream(ctx, id);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${file.filename}"`);
    res.send(file.buffer);
  }

  @Patch(':id/extraction')
  @RequirePermissions('documents:review')
  updateExtraction(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateExtractionDto,
  ) {
    return this.documentsService.updateExtraction(ctx, id, user.userId, dto);
  }

  @Post(':id/confirm')
  @RequirePermissions('documents:post')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiOperation({ summary: 'Confirm human-reviewed extraction and post balanced Expense to GL' })
  async confirm(
    @CurrentBusiness() ctx: BusinessContext,
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ConfirmDocumentDto,
    @Headers('idempotency-key') keyHeader: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const key = this.idempotencyService.requireKey(keyHeader);
    const outcome = await this.idempotencyService.execute({
      businessId: ctx.businessId,
      endpoint: `POST /documents/${id}/confirm`,
      key,
      payload: { id, ...dto },
      successStatus: 201,
      handler: () => this.documentsService.confirmAndPost(ctx, id, user.userId, dto),
    });
    res.status(outcome.status);
    if (outcome.replayed) res.setHeader('X-Idempotent-Replay', 'true');
    return outcome.body;
  }
}
