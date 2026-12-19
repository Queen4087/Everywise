import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { FinancialAccountType, PaymentMethodType } from '@prisma/client';
import {
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

const DECIMAL_SIGNED_REGEX = /^-?\d+(\.\d{1,4})?$/;
const POSITIVE_DECIMAL_REGEX = /^\d+(\.\d{1,4})?$/;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export class CreateFinancialAccountDto {
  @ApiProperty({ example: 'Awash Bank Current Account' })
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @ApiProperty({ enum: FinancialAccountType })
  @IsEnum(FinancialAccountType)
  accountType!: FinancialAccountType;

  @ApiPropertyOptional({ example: 'Awash Bank' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  providerName?: string;

  @ApiPropertyOptional({ example: '****4821' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  accountNumberMasked?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiProperty({ description: 'Control GL Account UUID (1010, 1020, or 1030)' })
  @IsUUID()
  glAccountId!: string;
}

export class UpdateFinancialAccountDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  providerName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(40)
  accountNumberMasked?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreatePaymentMethodDto {
  @ApiProperty({ example: 'CBE Birr QR' })
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name!: string;

  @ApiProperty({ enum: PaymentMethodType })
  @IsEnum(PaymentMethodType)
  methodType!: PaymentMethodType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  defaultFinancialAccountId?: string;
}

export class CreateTransferDto {
  @ApiProperty()
  @IsUUID()
  branchId!: string;

  @ApiProperty()
  @IsUUID()
  fromFinancialAccountId!: string;

  @ApiProperty()
  @IsUUID()
  toFinancialAccountId!: string;

  @ApiProperty({ example: '2026-12-19' })
  @Matches(ISO_DATE_REGEX)
  txDate!: string;

  @ApiProperty({ example: '25000.0000' })
  @IsString()
  @Matches(POSITIVE_DECIMAL_REGEX)
  amount!: string;

  @ApiProperty({ example: 'Telebirr to Commercial Bank settlement' })
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  description!: string;
}

export class CreateReconciliationDto {
  @ApiProperty()
  @IsUUID()
  financialAccountId!: string;

  @ApiProperty({ example: '2026-12-19' })
  @Matches(ISO_DATE_REGEX)
  statementDate!: string;

  @ApiProperty({ example: '125000.0000' })
  @IsString()
  @Matches(DECIMAL_SIGNED_REGEX)
  statementClosingBalance!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class CashFlowSummaryQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ example: '2026-01-01' })
  @IsOptional()
  @Matches(ISO_DATE_REGEX)
  startDate?: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @IsOptional()
  @Matches(ISO_DATE_REGEX)
  endDate?: string;
}
