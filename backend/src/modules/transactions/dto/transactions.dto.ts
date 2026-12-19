import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  FinancialTransactionType,
  TransactionApprovalStatus,
  TransactionCategoryKind,
} from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

const POSITIVE_DECIMAL_REGEX = /^\d+(\.\d{1,4})?$/;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export class CreateTransactionCategoryDto {
  @ApiProperty({ example: 'Packaging Supplies' })
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name!: string;

  @ApiProperty({ enum: TransactionCategoryKind })
  @IsEnum(TransactionCategoryKind)
  kind!: TransactionCategoryKind;

  @ApiProperty({ description: 'Default GL Account UUID' })
  @IsUUID()
  defaultAccountId!: string;
}

export class ListCategoriesQueryDto {
  @ApiPropertyOptional({ enum: TransactionCategoryKind })
  @IsOptional()
  @IsEnum(TransactionCategoryKind)
  kind?: TransactionCategoryKind;
}

export class CreateTransactionDto {
  @ApiProperty()
  @IsUUID()
  branchId!: string;

  @ApiProperty({ enum: FinancialTransactionType })
  @IsEnum(FinancialTransactionType)
  txType!: FinancialTransactionType;

  @ApiProperty({ example: '2026-12-19' })
  @Matches(ISO_DATE_REGEX, { message: 'txDate must be YYYY-MM-DD.' })
  txDate!: string;

  @ApiProperty({ example: '5000.0000' })
  @IsString()
  @Matches(POSITIVE_DECIMAL_REGEX, {
    message: 'amount must be a positive decimal string with up to 4 decimal places.',
  })
  amount!: string;

  @ApiPropertyOptional({ example: '0.0000' })
  @IsOptional()
  @IsString()
  @Matches(POSITIVE_DECIMAL_REGEX)
  taxAmount?: string;

  @ApiPropertyOptional({ example: '0.0000', description: 'Interest portion for LOAN_REPAYMENT' })
  @IsOptional()
  @IsString()
  @Matches(POSITIVE_DECIMAL_REGEX)
  interestAmount?: string;

  @ApiProperty({ example: 'Monthly shop rent - Dire Dawa HQ' })
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  description!: string;

  @ApiPropertyOptional({ example: 'Ethio Telecom' })
  @IsOptional()
  @IsString()
  @MaxLength(140)
  counterpartyName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  paymentMethodId?: string;

  @ApiProperty({ description: 'Primary cash/bank/mobile-money financial account UUID' })
  @IsUUID()
  financialAccountId!: string;

  @ApiPropertyOptional({ description: 'Target financial account UUID (required for TRANSFER)' })
  @IsOptional()
  @IsUUID()
  targetFinancialAccountId?: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  postImmediately?: boolean;
}

export class UpdateTransactionDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Matches(ISO_DATE_REGEX)
  txDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(POSITIVE_DECIMAL_REGEX)
  amount?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(POSITIVE_DECIMAL_REGEX)
  taxAmount?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(POSITIVE_DECIMAL_REGEX)
  interestAmount?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(140)
  counterpartyName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  categoryId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  paymentMethodId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  financialAccountId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  targetFinancialAccountId?: string | null;
}

export class RejectTransactionDto {
  @ApiProperty({ example: 'Missing supporting receipt' })
  @IsString()
  @MinLength(5)
  @MaxLength(255)
  reason!: string;
}

export class ReverseTransactionDto {
  @ApiProperty({ example: 'Duplicate payment recorded' })
  @IsString()
  @MinLength(5)
  @MaxLength(255)
  reason!: string;

  @ApiPropertyOptional({ example: '2026-12-19' })
  @IsOptional()
  @Matches(ISO_DATE_REGEX)
  reversalDate?: string;
}

export class ListTransactionsQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ enum: FinancialTransactionType })
  @IsOptional()
  @IsEnum(FinancialTransactionType)
  txType?: FinancialTransactionType;

  @ApiPropertyOptional({ enum: TransactionApprovalStatus })
  @IsOptional()
  @IsEnum(TransactionApprovalStatus)
  status?: TransactionApprovalStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  financialAccountId?: string;

  @ApiPropertyOptional({ example: '2026-01-01' })
  @IsOptional()
  @Matches(ISO_DATE_REGEX)
  startDate?: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @IsOptional()
  @Matches(ISO_DATE_REGEX)
  endDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 25 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
