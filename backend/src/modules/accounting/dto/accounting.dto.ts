import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  AccountingPeriodStatus,
  AccountType,
  JournalEntryStatus,
  JournalSourceType,
  NormalBalance,
} from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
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
  ValidateNested,
} from 'class-validator';

const POSITIVE_OR_ZERO_DECIMAL_REGEX = /^\d+(\.\d{1,4})?$/;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export class CreateAccountDto {
  @ApiProperty({ example: '6060' })
  @IsString()
  @MinLength(2)
  @MaxLength(24)
  @Matches(/^[A-Za-z0-9-]+$/, {
    message: 'Account code must contain only letters, digits, or hyphens.',
  })
  code!: string;

  @ApiProperty({ example: 'Delivery Fuel Expense' })
  @IsString()
  @MinLength(2)
  @MaxLength(140)
  name!: string;

  @ApiProperty({ enum: AccountType })
  @IsEnum(AccountType)
  type!: AccountType;

  @ApiPropertyOptional({ example: 'OPERATING_EXPENSE' })
  @IsOptional()
  @IsString()
  @MaxLength(48)
  subType?: string;

  @ApiPropertyOptional({ enum: NormalBalance })
  @IsOptional()
  @IsEnum(NormalBalance)
  normalBalance?: NormalBalance;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  parentId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  description?: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isControlAccount?: boolean;
}

export class UpdateAccountDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(140)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(48)
  subType?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  parentId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class ListAccountsQueryDto {
  @ApiPropertyOptional({ enum: AccountType })
  @IsOptional()
  @IsEnum(AccountType)
  type?: AccountType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  @Type(() => Boolean)
  includeInactive?: boolean;
}

export class CreatePeriodDto {
  @ApiProperty({ example: 'December 2026' })
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name!: string;

  @ApiProperty({ example: '2026-12-01' })
  @Matches(ISO_DATE_REGEX, { message: 'startDate must be YYYY-MM-DD.' })
  startDate!: string;

  @ApiProperty({ example: '2026-12-31' })
  @Matches(ISO_DATE_REGEX, { message: 'endDate must be YYYY-MM-DD.' })
  endDate!: string;
}

export class GenerateFiscalYearPeriodsDto {
  @ApiProperty({ example: 2026, description: 'Starting Gregorian year of the fiscal year' })
  @IsInt()
  @Min(2000)
  @Max(2100)
  year!: number;
}

export class ReopenPeriodDto {
  @ApiProperty({ example: 'Late adjustment invoice received from supplier' })
  @IsString()
  @MinLength(5)
  @MaxLength(255)
  reason!: string;
}

export class ListPeriodsQueryDto {
  @ApiPropertyOptional({ enum: AccountingPeriodStatus })
  @IsOptional()
  @IsEnum(AccountingPeriodStatus)
  status?: AccountingPeriodStatus;
}

export class JournalLineInputDto {
  @ApiProperty({ description: 'GL Account UUID' })
  @IsUUID()
  accountId!: string;

  @ApiPropertyOptional({ description: 'Defaults to header branchId when omitted' })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiProperty({ example: '10000.0000', description: 'Non-negative decimal string (max 4 decimals)' })
  @IsString()
  @Matches(POSITIVE_OR_ZERO_DECIMAL_REGEX, {
    message: 'debitAmount must be a non-negative decimal string with up to 4 decimal places.',
  })
  debitAmount!: string;

  @ApiProperty({ example: '0.0000', description: 'Non-negative decimal string (max 4 decimals)' })
  @IsString()
  @Matches(POSITIVE_OR_ZERO_DECIMAL_REGEX, {
    message: 'creditAmount must be a non-negative decimal string with up to 4 decimal places.',
  })
  creditAmount!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(32)
  partyType?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  partyId?: string;
}

export class CreateJournalEntryDto {
  @ApiProperty({ description: 'Primary branch UUID for this entry' })
  @IsUUID()
  branchId!: string;

  @ApiProperty({ example: '2026-12-19' })
  @Matches(ISO_DATE_REGEX, { message: 'entryDate must be YYYY-MM-DD.' })
  entryDate!: string;

  @ApiProperty({ example: 'Monthly shop rent payment - Dire Dawa HQ' })
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  description!: string;

  @ApiPropertyOptional({ enum: JournalSourceType, default: JournalSourceType.MANUAL })
  @IsOptional()
  @IsEnum(JournalSourceType)
  sourceType?: JournalSourceType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(64)
  sourceId?: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isAdjusting?: boolean;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  postImmediately?: boolean;

  @ApiProperty({ type: [JournalLineInputDto] })
  @IsArray()
  @ArrayMinSize(2)
  @ValidateNested({ each: true })
  @Type(() => JournalLineInputDto)
  lines!: JournalLineInputDto[];
}

export class ReverseJournalEntryDto {
  @ApiProperty({ example: 'Posted against wrong expense account' })
  @IsString()
  @MinLength(5)
  @MaxLength(255)
  reason!: string;

  @ApiPropertyOptional({ example: '2026-12-19' })
  @IsOptional()
  @Matches(ISO_DATE_REGEX, { message: 'reversalDate must be YYYY-MM-DD.' })
  reversalDate?: string;
}

export class ListJournalEntriesQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ enum: JournalEntryStatus })
  @IsOptional()
  @IsEnum(JournalEntryStatus)
  status?: JournalEntryStatus;

  @ApiPropertyOptional({ enum: JournalSourceType })
  @IsOptional()
  @IsEnum(JournalSourceType)
  sourceType?: JournalSourceType;

  @ApiPropertyOptional({ example: '2026-01-01' })
  @IsOptional()
  @IsDateString()
  startDate?: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @IsOptional()
  @IsDateString()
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

export class GeneralLedgerQueryDto {
  @ApiProperty({ description: 'Account UUID to inspect' })
  @IsUUID()
  accountId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ example: '2026-01-01' })
  @IsOptional()
  @Matches(ISO_DATE_REGEX, { message: 'startDate must be YYYY-MM-DD.' })
  startDate?: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @IsOptional()
  @Matches(ISO_DATE_REGEX, { message: 'endDate must be YYYY-MM-DD.' })
  endDate?: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;
}

export class TrialBalanceQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ example: '2026-01-01' })
  @IsOptional()
  @Matches(ISO_DATE_REGEX, { message: 'startDate must be YYYY-MM-DD.' })
  startDate?: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @IsOptional()
  @Matches(ISO_DATE_REGEX, { message: 'asOfDate must be YYYY-MM-DD.' })
  asOfDate?: string;
}

export class StatementSummaryQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ example: '2026-01-01' })
  @IsOptional()
  @Matches(ISO_DATE_REGEX, { message: 'startDate must be YYYY-MM-DD.' })
  startDate?: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @IsOptional()
  @Matches(ISO_DATE_REGEX, { message: 'endDate must be YYYY-MM-DD.' })
  endDate?: string;
}
