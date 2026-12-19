import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentType, Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'crypto';
import * as fs from 'fs/promises';
import * as path from 'path';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/database/prisma.service';
import { BusinessContext } from '../../common/decorators/auth.decorators';
import { formatMoneyDb, parseDateOnlyUtc, toIsoDateOnly } from '../../common/utils/decimal.utils';
import { TransactionsService } from '../transactions/transactions.service';
import {
  ConfirmDocumentDto,
  UpdateExtractionDto,
} from './dto/documents.dto';
import { sanitizeOriginalFilename, verifyDocumentMagicBytes } from './documents.utils';

export interface UploadedDocumentFile {
  originalname: string;
  buffer: Buffer;
  size: number;
}

interface AiOcrResponse {
  modelVersion: string;
  durationMs: number;
  merchantName: string | null;
  receiptNumber: string | null;
  receiptDate: string | null;
  currency: string;
  subtotal: string | null;
  taxAmount: string | null;
  totalAmount: string | null;
  paymentMethodHint: string | null;
  mathConsistent: boolean;
  consistencyNote: string | null;
  overallConfidence: string;
  fieldConfidences: Record<string, string>;
  rawOcrText: string;
  items: Array<{
    lineNo: number;
    description: string;
    quantity: string;
    unitPrice: string | null;
    lineTotal: string;
    confidence: string;
  }>;
}

const DOC_INCLUDE = {
  branch: { select: { id: true, code: true, name: true } },
  uploadedByUser: { select: { id: true, fullName: true } },
  extraction: {
    include: {
      items: { orderBy: { lineNo: 'asc' as const } },
    },
  },
  processingLogs: { orderBy: { createdAt: 'desc' as const }, take: 10 },
} satisfies Prisma.DocumentInclude;

type LoadedDocument = Prisma.DocumentGetPayload<{ include: typeof DOC_INCLUDE }>;

@Injectable()
export class DocumentsService {
  private readonly logger = new Logger(DocumentsService.name);
  private readonly storageRoot: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly transactionsService: TransactionsService,
    private readonly auditService: AuditService,
  ) {
    this.storageRoot = path.resolve(
      this.configService.get<string>('DOCUMENT_STORAGE_DIR', '.uploads'),
    );
  }

  private resolveBranchFilter(
    ctx: BusinessContext,
    requestedBranchId?: string,
  ): string | { in: string[] } | undefined {
    if (requestedBranchId) {
      if (!ctx.allBranches && !ctx.allowedBranchIds.includes(requestedBranchId)) {
        throw new ForbiddenException({
          errorCode: 'BRANCH_ACCESS_DENIED',
          message: 'You do not have access to the requested branch.',
        });
      }
      return requestedBranchId;
    }
    if (!ctx.allBranches) {
      return { in: ctx.allowedBranchIds };
    }
    return undefined;
  }

  private serialize(doc: LoadedDocument) {
    return {
      ...doc,
      extraction: doc.extraction
        ? {
            ...doc.extraction,
            receiptDate: doc.extraction.receiptDate
              ? toIsoDateOnly(doc.extraction.receiptDate)
              : null,
            subtotal: doc.extraction.subtotal
              ? formatMoneyDb(doc.extraction.subtotal.toString())
              : null,
            taxAmount: doc.extraction.taxAmount
              ? formatMoneyDb(doc.extraction.taxAmount.toString())
              : null,
            totalAmount: doc.extraction.totalAmount
              ? formatMoneyDb(doc.extraction.totalAmount.toString())
              : null,
            overallConfidence: doc.extraction.overallConfidence.toFixed(4),
            items: doc.extraction.items.map((item) => ({
              ...item,
              quantity: item.quantity.toFixed(6),
              unitPrice: item.unitPrice ? formatMoneyDb(item.unitPrice.toString()) : null,
              lineTotal: formatMoneyDb(item.lineTotal.toString()),
              confidence: item.confidence.toFixed(4),
            })),
          }
        : null,
    };
  }

  private safeDiskPath(storageKey: string): string {
    const resolved = path.resolve(this.storageRoot, storageKey);
    if (!resolved.startsWith(this.storageRoot + path.sep)) {
      throw new BadRequestException('Invalid storage key.');
    }
    return resolved;
  }

  async upload(
    ctx: BusinessContext,
    actorUserId: string,
    branchId: string,
    documentType: DocumentType,
    file: UploadedDocumentFile | undefined,
  ) {
    this.resolveBranchFilter(ctx, branchId);
    if (!file?.buffer) {
      throw new BadRequestException('Document file is required (multipart field "file").');
    }

    // 1. Magic-byte verification (never trust extension/MIME header)
    const verified = verifyDocumentMagicBytes(file.buffer);
    const sha256Hash = createHash('sha256').update(file.buffer).digest('hex');
    const safeFilename = sanitizeOriginalFilename(file.originalname);

    // 2. Randomized private UUID storage key
    const storageKey = path.posix.join(
      'businesses',
      ctx.businessId,
      `${randomUUID()}.${verified.extension}`,
    );
    const fullPath = this.safeDiskPath(storageKey);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, file.buffer);

    // 3. Check exact binary duplicate candidate before saving
    const exactDuplicate = await this.prisma.document.findFirst({
      where: { businessId: ctx.businessId, sha256Hash },
      orderBy: { createdAt: 'asc' },
      select: { id: true, originalFilename: true, createdAt: true },
    });

    const doc = await this.prisma.document.create({
      data: {
        businessId: ctx.businessId,
        branchId,
        uploadedByUserId: actorUserId,
        originalFilename: safeFilename,
        mimeType: verified.mimeType,
        fileSizeBytes: file.buffer.length,
        sha256Hash,
        storageKey,
        documentType,
        ocrStatus: 'PENDING',
      },
      include: DOC_INCLUDE,
    });

    await this.prisma.documentProcessingLog.create({
      data: {
        documentId: doc.id,
        stage: 'UPLOAD_VALIDATED',
        status: 'OK',
        metadata: {
          mimeType: verified.mimeType,
          duplicateDetected: Boolean(exactDuplicate),
        },
      },
    });

    // Run OCR extraction against isolated Python AI sidecar (falls back gracefully if offline)
    await this.runOcrExtraction(doc.id, ctx.businessId, file.buffer, verified.mimeType, safeFilename, exactDuplicate?.id ?? null);

    await this.auditService.log({
      businessId: ctx.businessId,
      actorUserId,
      action: 'DOCUMENT_UPLOADED',
      entityType: 'document',
      entityId: doc.id,
      afterJson: { originalFilename: safeFilename, mimeType: verified.mimeType },
    });

    const refreshed = await this.prisma.document.findUniqueOrThrow({
      where: { id: doc.id },
      include: DOC_INCLUDE,
    });
    return this.serialize(refreshed);
  }

  private async runOcrExtraction(
    documentId: string,
    businessId: string,
    buffer: Buffer,
    mimeType: string,
    filename: string,
    exactDuplicateId: string | null,
  ): Promise<void> {
    const aiUrl = this.configService.get<string>('AI_SERVICE_URL', 'http://localhost:8000');
    const token = this.configService.get<string>('AI_INTERNAL_SERVICE_TOKEN', '');

    await this.prisma.document.update({
      where: { id: documentId },
      data: { ocrStatus: 'PROCESSING' },
    });

    const started = Date.now();
    try {
      const response = await fetch(`${aiUrl}/internal/ocr/extract`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-Service-Token': token,
        },
        body: JSON.stringify({
          contentBase64: buffer.toString('base64'),
          mimeType,
          filename,
        }),
        signal: AbortSignal.timeout(15000),
      });

      if (!response.ok) {
        throw new Error(`AI OCR endpoint returned HTTP ${response.status}`);
      }

      const data = (await response.json()) as AiOcrResponse;

      // Secondary fuzzy duplicate detection by (receiptDate, totalAmount)
      let duplicateCandidateId = exactDuplicateId;
      if (!duplicateCandidateId && data.totalAmount && data.receiptDate) {
        const fuzzy = await this.prisma.documentExtraction.findFirst({
          where: {
            document: { businessId, id: { not: documentId } },
            receiptDate: parseDateOnlyUtc(data.receiptDate),
            totalAmount: new Prisma.Decimal(data.totalAmount),
          },
          select: { documentId: true },
        });
        if (fuzzy) duplicateCandidateId = fuzzy.documentId;
      }

      const extraction = await this.prisma.documentExtraction.create({
        data: {
          documentId,
          modelVersion: data.modelVersion,
          merchantName: data.merchantName,
          receiptNumber: data.receiptNumber,
          receiptDate: data.receiptDate ? parseDateOnlyUtc(data.receiptDate) : null,
          currency: data.currency || 'ETB',
          subtotal: data.subtotal ? new Prisma.Decimal(data.subtotal) : null,
          taxAmount: data.taxAmount ? new Prisma.Decimal(data.taxAmount) : null,
          totalAmount: data.totalAmount ? new Prisma.Decimal(data.totalAmount) : null,
          paymentMethodHint: data.paymentMethodHint,
          overallConfidence: new Prisma.Decimal(data.overallConfidence || '0'),
          fieldConfidences: data.fieldConfidences ?? {},
          mathConsistent: Boolean(data.mathConsistent),
          consistencyNote: data.consistencyNote,
          rawOcrText: data.rawOcrText,
          rawStructuredJson: data as unknown as Prisma.InputJsonValue,
          duplicateCandidateDocumentId: duplicateCandidateId,
        },
      });

      if (Array.isArray(data.items) && data.items.length > 0) {
        await this.prisma.receiptItem.createMany({
          data: data.items.map((item) => ({
            extractionId: extraction.id,
            lineNo: item.lineNo,
            description: item.description,
            quantity: new Prisma.Decimal(item.quantity),
            unitPrice: item.unitPrice ? new Prisma.Decimal(item.unitPrice) : null,
            lineTotal: new Prisma.Decimal(item.lineTotal),
            confidence: new Prisma.Decimal(item.confidence || '0'),
          })),
        });
      }

      await this.prisma.document.update({
        where: { id: documentId },
        data: { ocrStatus: 'EXTRACTED' },
      });

      await this.prisma.documentProcessingLog.create({
        data: {
          documentId,
          stage: 'OCR_EXTRACTION',
          status: 'OK',
          durationMs: Date.now() - started,
          metadata: { modelVersion: data.modelVersion, mathConsistent: data.mathConsistent },
        },
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'OCR service unavailable';
      this.logger.warn(`OCR extraction fallback for ${documentId}: ${msg}`);

      // Create empty editable extraction so user can still enter fields manually without losing upload
      await this.prisma.documentExtraction.create({
        data: {
          documentId,
          modelVersion: 'manual-fallback',
          currency: 'ETB',
          overallConfidence: new Prisma.Decimal('0.0000'),
          fieldConfidences: { merchantName: '0.0000', receiptDate: '0.0000', totalAmount: '0.0000' },
          mathConsistent: false,
          consistencyNote: 'AI OCR sidecar was unavailable. Enter receipt fields manually to confirm.',
          duplicateCandidateDocumentId: exactDuplicateId,
        },
      });

      await this.prisma.document.update({
        where: { id: documentId },
        data: { ocrStatus: 'EXTRACTED' },
      });

      await this.prisma.documentProcessingLog.create({
        data: {
          documentId,
          stage: 'OCR_EXTRACTION',
          status: 'FALLBACK_MANUAL',
          durationMs: Date.now() - started,
          errorMessage: msg.slice(0, 480),
        },
      });
    }
  }

  async list(ctx: BusinessContext, branchId?: string) {
    const branchFilter = this.resolveBranchFilter(ctx, branchId);
    const docs = await this.prisma.document.findMany({
      where: {
        businessId: ctx.businessId,
        ...(branchFilter ? { branchId: branchFilter } : {}),
      },
      include: DOC_INCLUDE,
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return docs.map((d) => this.serialize(d));
  }

  async getById(ctx: BusinessContext, id: string) {
    const doc = await this.prisma.document.findFirst({
      where: { id, businessId: ctx.businessId },
      include: DOC_INCLUDE,
    });
    if (!doc) throw new NotFoundException('Document not found.');
    this.resolveBranchFilter(ctx, doc.branchId);
    return this.serialize(doc);
  }

  async getPreviewStream(ctx: BusinessContext, id: string): Promise<{ buffer: Buffer; mimeType: string; filename: string }> {
    const doc = await this.prisma.document.findFirst({
      where: { id, businessId: ctx.businessId },
    });
    if (!doc) throw new NotFoundException('Document not found.');
    this.resolveBranchFilter(ctx, doc.branchId);

    const buffer = await fs.readFile(this.safeDiskPath(doc.storageKey));
    return { buffer, mimeType: doc.mimeType, filename: doc.originalFilename };
  }

  async updateExtraction(ctx: BusinessContext, id: string, actorUserId: string, dto: UpdateExtractionDto) {
    const doc = await this.prisma.document.findFirst({
      where: { id, businessId: ctx.businessId },
      include: { extraction: true },
    });
    if (!doc || !doc.extraction) throw new NotFoundException('Document extraction not found.');
    this.resolveBranchFilter(ctx, doc.branchId);

    if (doc.ocrStatus === 'POSTED') {
      throw new UnprocessableEntityException('Posted documents cannot be modified.');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.documentExtraction.update({
        where: { id: doc.extraction!.id },
        data: {
          merchantName: dto.merchantName !== undefined ? dto.merchantName.trim() || null : undefined,
          receiptNumber: dto.receiptNumber !== undefined ? dto.receiptNumber.trim() || null : undefined,
          receiptDate: dto.receiptDate ? parseDateOnlyUtc(dto.receiptDate) : undefined,
          subtotal: dto.subtotal ? new Prisma.Decimal(dto.subtotal) : undefined,
          taxAmount: dto.taxAmount ? new Prisma.Decimal(dto.taxAmount) : undefined,
          totalAmount: dto.totalAmount ? new Prisma.Decimal(dto.totalAmount) : undefined,
          suggestedCategoryId: dto.suggestedCategoryId !== undefined ? dto.suggestedCategoryId : undefined,
          userCorrectionsJson: dto as unknown as Prisma.InputJsonValue,
        },
      });
      await tx.document.update({
        where: { id },
        data: { ocrStatus: 'REVIEWED' },
      });
    });

    await this.auditService.log({
      businessId: ctx.businessId,
      actorUserId,
      action: 'DOCUMENT_EXTRACTION_REVIEWED',
      entityType: 'document',
      entityId: id,
    });

    return this.getById(ctx, id);
  }

  /**
   * Mandatory human confirmation step: creates & posts a balanced Expense transaction
   * in the double-entry GL and links it back to the source document.
   */
  async confirmAndPost(
    ctx: BusinessContext,
    id: string,
    actorUserId: string,
    dto: ConfirmDocumentDto,
  ) {
    const doc = await this.prisma.document.findFirst({
      where: { id, businessId: ctx.businessId },
      include: { extraction: true },
    });
    if (!doc) throw new NotFoundException('Document not found.');
    this.resolveBranchFilter(ctx, doc.branchId);

    if (doc.ocrStatus === 'POSTED') {
      throw new UnprocessableEntityException('Document has already been confirmed and posted.');
    }

    const postedTx = await this.transactionsService.createTransaction(ctx, actorUserId, {
      branchId: doc.branchId,
      txType: 'EXPENSE',
      txDate: dto.txDate,
      amount: dto.totalAmount,
      taxAmount: dto.taxAmount ?? '0',
      description: dto.description,
      counterpartyName: dto.counterpartyName ?? doc.extraction?.merchantName ?? undefined,
      categoryId: dto.categoryId ?? doc.extraction?.suggestedCategoryId ?? undefined,
      financialAccountId: dto.financialAccountId,
      postImmediately: true,
    });

    await this.prisma.$transaction(async (tx) => {
      await tx.document.update({
        where: { id },
        data: { ocrStatus: 'POSTED', linkedTransactionId: postedTx.id },
      });
      if (doc.extraction) {
        await tx.documentExtraction.update({
          where: { id: doc.extraction.id },
          data: { confirmedByUserId: actorUserId, confirmedAt: new Date() },
        });
      }
    });

    await this.auditService.log({
      businessId: ctx.businessId,
      actorUserId,
      action: 'DOCUMENT_CONFIRMED_AND_POSTED',
      entityType: 'document',
      entityId: id,
      afterJson: { transactionId: postedTx.id, referenceNo: postedTx.referenceNo },
    });

    return { document: await this.getById(ctx, id), transaction: postedTx };
  }
}
