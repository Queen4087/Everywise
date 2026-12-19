import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { DocumentType } from '@prisma/client';
import { IsEnum, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength } from 'class-validator';

const DECIMAL_REGEX = /^\d+(\.\d{1,4})?$/;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export class UploadDocumentDto {
  @ApiProperty()
  @IsUUID()
  branchId!: string;

  @ApiPropertyOptional({ enum: DocumentType, default: DocumentType.RECEIPT })
  @IsOptional()
  @IsEnum(DocumentType)
  documentType?: DocumentType;
}

export class UpdateExtractionDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(180)
  merchantName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  receiptNumber?: string;

  @ApiPropertyOptional({ example: '2026-12-19' })
  @IsOptional()
  @Matches(ISO_DATE_REGEX)
  receiptDate?: string;

  @ApiPropertyOptional({ example: '1000.0000' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_REGEX)
  subtotal?: string;

  @ApiPropertyOptional({ example: '150.0000' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_REGEX)
  taxAmount?: string;

  @ApiPropertyOptional({ example: '1150.0000' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_REGEX)
  totalAmount?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  suggestedCategoryId?: string | null;
}

export class ConfirmDocumentDto {
  @ApiProperty({ description: 'Financial account to charge this expense against' })
  @IsUUID()
  financialAccountId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiProperty({ example: '2026-12-19' })
  @Matches(ISO_DATE_REGEX)
  txDate!: string;

  @ApiProperty({ example: '1150.0000' })
  @IsString()
  @Matches(DECIMAL_REGEX)
  totalAmount!: string;

  @ApiPropertyOptional({ example: '150.0000' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_REGEX)
  taxAmount?: string;

  @ApiProperty({ example: 'Packaging supplies receipt' })
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  description!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(140)
  counterpartyName?: string;
}
