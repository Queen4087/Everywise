import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { InvoiceType, SalePurchasePaymentType } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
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

const QTY_REGEX = /^\d+(\.\d{1,6})?$/;
const MONEY_REGEX = /^\d+(\.\d{1,4})?$/;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export class CreatePartyDto {
  @ApiProperty({ example: 'CUST-001' })
  @IsString()
  @MinLength(2)
  @MaxLength(32)
  code!: string;

  @ApiProperty({ example: 'Sabian Hotel & Restaurant' })
  @IsString()
  @MinLength(2)
  @MaxLength(140)
  name!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(32)
  phone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  email?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(40)
  tinNumber?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  address?: string;

  @ApiPropertyOptional({ default: 30 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(365)
  paymentTermsDays?: number;

  @ApiPropertyOptional({ example: '50000.0000' })
  @IsOptional()
  @IsString()
  @Matches(MONEY_REGEX)
  creditLimit?: string;
}

export class SaleItemInputDto {
  @ApiProperty()
  @IsUUID()
  productId!: string;

  @ApiProperty({ example: '2.000000' })
  @IsString()
  @Matches(QTY_REGEX)
  quantity!: string;

  @ApiPropertyOptional({ example: '4950.0000' })
  @IsOptional()
  @IsString()
  @Matches(MONEY_REGEX)
  unitPrice?: string;

  @ApiPropertyOptional({ example: '15.0000', description: 'Tax percentage e.g., 15 for 15% VAT' })
  @IsOptional()
  @IsString()
  @Matches(MONEY_REGEX)
  taxRatePercent?: string;
}

export class CreateSaleDto {
  @ApiProperty()
  @IsUUID()
  branchId!: string;

  @ApiProperty({ example: '2026-12-19' })
  @Matches(ISO_DATE_REGEX)
  saleDate!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  customerId?: string;

  @ApiProperty({ enum: SalePurchasePaymentType })
  @IsEnum(SalePurchasePaymentType)
  paymentType!: SalePurchasePaymentType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  paymentMethodId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  financialAccountId?: string;

  @ApiPropertyOptional({ example: '0.0000' })
  @IsOptional()
  @IsString()
  @Matches(MONEY_REGEX)
  discountAmount?: string;

  @ApiPropertyOptional({ example: '0.0000', description: 'Required for MIXED payment type' })
  @IsOptional()
  @IsString()
  @Matches(MONEY_REGEX)
  paidAmount?: string;

  @ApiPropertyOptional({ example: '2027-01-18' })
  @IsOptional()
  @Matches(ISO_DATE_REGEX)
  dueDate?: string;

  @ApiProperty({ type: [SaleItemInputDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => SaleItemInputDto)
  items!: SaleItemInputDto[];
}

export class PurchaseItemInputDto {
  @ApiProperty()
  @IsUUID()
  productId!: string;

  @ApiProperty({ example: '10.000000' })
  @IsString()
  @Matches(QTY_REGEX)
  quantity!: string;

  @ApiProperty({ example: '4200.000000', description: 'Net unit purchase cost (excl. recoverable VAT)' })
  @IsString()
  @Matches(QTY_REGEX)
  unitCost!: string;

  @ApiPropertyOptional({ example: '15.0000' })
  @IsOptional()
  @IsString()
  @Matches(MONEY_REGEX)
  taxRatePercent?: string;
}

export class CreatePurchaseDto {
  @ApiProperty()
  @IsUUID()
  branchId!: string;

  @ApiProperty({ example: '2026-12-19' })
  @Matches(ISO_DATE_REGEX)
  purchaseDate!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  supplierId?: string;

  @ApiProperty({ enum: SalePurchasePaymentType })
  @IsEnum(SalePurchasePaymentType)
  paymentType!: SalePurchasePaymentType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  paymentMethodId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  financialAccountId?: string;

  @ApiPropertyOptional({ example: '0.0000' })
  @IsOptional()
  @IsString()
  @Matches(MONEY_REGEX)
  withholdingAmount?: string;

  @ApiPropertyOptional({ example: '0.0000' })
  @IsOptional()
  @IsString()
  @Matches(MONEY_REGEX)
  paidAmount?: string;

  @ApiPropertyOptional({ example: '2027-01-18' })
  @IsOptional()
  @Matches(ISO_DATE_REGEX)
  dueDate?: string;

  @ApiProperty({ type: [PurchaseItemInputDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => PurchaseItemInputDto)
  items!: PurchaseItemInputDto[];
}

export class RecordPartyPaymentDto {
  @ApiProperty()
  @IsUUID()
  branchId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  invoiceId?: string;

  @ApiProperty({ example: '2026-12-19' })
  @Matches(ISO_DATE_REGEX)
  paymentDate!: string;

  @ApiProperty({ example: '5000.0000' })
  @IsString()
  @Matches(MONEY_REGEX)
  amount!: string;

  @ApiProperty()
  @IsUUID()
  financialAccountId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  paymentMethodId?: string;
}

export class AgingQueryDto {
  @ApiProperty({ enum: InvoiceType })
  @IsEnum(InvoiceType)
  invoiceType!: InvoiceType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;
}
