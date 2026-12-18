import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CalendarDisplay, LocaleCode, TaxType } from '@prisma/client';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export enum TaxPreset {
  VAT_15 = 'VAT_15',
  TOT_2 = 'TOT_2',
  NON_VAT = 'NON_VAT',
}

export class CreateBusinessDto {
  @ApiProperty({ example: 'Dire Dawa General Store' })
  @IsString()
  @MinLength(2)
  @MaxLength(180)
  name!: string;

  @ApiProperty({ example: 'Retail Shop' })
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  businessType!: string;

  @ApiPropertyOptional({ example: 'ET-DD-2026-0041' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  registrationNo?: string;

  @ApiPropertyOptional({ example: '0041928371' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  tinNumber?: string;

  @ApiPropertyOptional({ default: 'ET' })
  @IsOptional()
  @IsString()
  @MaxLength(4)
  countryCode?: string;

  @ApiPropertyOptional({ default: 'ETB' })
  @IsOptional()
  @IsString()
  @MaxLength(8)
  baseCurrency?: string;

  @ApiPropertyOptional({ default: 'Africa/Addis_Ababa' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  timezone?: string;

  @ApiPropertyOptional({ default: 7, description: '1-12 (7 = July / Hamle Ethiopian FY)' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(12)
  fiscalYearStartMonth?: number;

  @ApiPropertyOptional({ example: 'Main Branch - Kezira' })
  @IsOptional()
  @IsString()
  @MaxLength(140)
  hqBranchName?: string;

  @ApiPropertyOptional({ example: 'Dire Dawa' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  city?: string;

  @ApiPropertyOptional({ example: 'Dire Dawa' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  region?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  address?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(32)
  phone?: string;

  @ApiPropertyOptional({ enum: TaxPreset })
  @IsOptional()
  @IsEnum(TaxPreset)
  taxPreset?: TaxPreset;
}

export class UpdateBusinessDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(180)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  businessType?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  registrationNo?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(40)
  tinNumber?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(64)
  timezone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(12)
  fiscalYearStartMonth?: number;

  @ApiPropertyOptional({ enum: LocaleCode })
  @IsOptional()
  @IsEnum(LocaleCode)
  defaultLocale?: LocaleCode;

  @ApiPropertyOptional({ enum: CalendarDisplay })
  @IsOptional()
  @IsEnum(CalendarDisplay)
  calendarDisplay?: CalendarDisplay;
}

export enum OnboardingStepName {
  PERSONAL = 'personal',
  BUSINESS = 'business',
  TAX = 'tax',
  BRANCH = 'branch',
  PAYMENT_METHODS = 'payment_methods',
  OPENING_BALANCES = 'opening_balances',
  INITIAL_PRODUCTS = 'initial_products',
  COMPLETE = 'complete',
}

export class OnboardingStepDto {
  @ApiProperty({ enum: OnboardingStepName })
  @IsEnum(OnboardingStepName)
  step!: OnboardingStepName;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  skip?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  payload?: Record<string, unknown>;
}

export class CreateTaxConfigDto {
  @ApiProperty({ example: 'Standard Ethiopian VAT 15%' })
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name!: string;

  @ApiProperty({ enum: TaxType })
  @IsEnum(TaxType)
  taxType!: TaxType;

  @ApiProperty({ example: '15.0000' })
  @IsString()
  @Matches(/^\d+(\.\d{1,4})?$/, { message: 'ratePercent must be a valid decimal string' })
  ratePercent!: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isInclusiveDefault?: boolean;

  @ApiProperty({ example: '2026-01-01T00:00:00.000Z' })
  @IsDateString()
  effectiveFrom!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  effectiveTo?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  appliesToBusinessType?: string;
}

export class UpdateTaxConfigDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^\d+(\.\d{1,4})?$/)
  ratePercent?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isInclusiveDefault?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
