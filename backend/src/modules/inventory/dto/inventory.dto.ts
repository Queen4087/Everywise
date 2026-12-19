import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ProductStatus, StockAdjustmentType } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';

const QTY_DECIMAL_REGEX = /^\d+(\.\d{1,6})?$/;
const MONEY_DECIMAL_REGEX = /^\d+(\.\d{1,4})?$/;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export class CreateProductCategoryDto {
  @ApiProperty({ example: 'Grains & Staples' })
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  parentId?: string;
}

export class CreateProductDto {
  @ApiProperty({ example: 'White Teff 50kg' })
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  name!: string;

  @ApiProperty({ example: 'TEFF-50KG' })
  @IsString()
  @MinLength(2)
  @MaxLength(64)
  sku!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(64)
  barcode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiPropertyOptional({ default: 'pcs' })
  @IsOptional()
  @IsString()
  @MaxLength(24)
  unit?: string;

  @ApiPropertyOptional({ example: '4200.000000' })
  @IsOptional()
  @IsString()
  @Matches(QTY_DECIMAL_REGEX)
  defaultPurchaseCost?: string;

  @ApiProperty({ example: '4950.0000' })
  @IsString()
  @Matches(MONEY_DECIMAL_REGEX)
  sellingPrice!: string;

  @ApiPropertyOptional({ example: '5' })
  @IsOptional()
  @IsString()
  @Matches(QTY_DECIMAL_REGEX)
  minStockLevel?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  defaultSupplierId?: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  trackInventory?: boolean;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isTaxable?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  description?: string;
}

export class UpdateProductDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  categoryId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(QTY_DECIMAL_REGEX)
  defaultPurchaseCost?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(MONEY_DECIMAL_REGEX)
  sellingPrice?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(QTY_DECIMAL_REGEX)
  minStockLevel?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isTaxable?: boolean;

  @ApiPropertyOptional({ enum: ProductStatus })
  @IsOptional()
  @IsEnum(ProductStatus)
  status?: ProductStatus;
}

export class StockAdjustmentDto {
  @ApiProperty()
  @IsUUID()
  branchId!: string;

  @ApiProperty()
  @IsUUID()
  productId!: string;

  @ApiProperty({ enum: StockAdjustmentType })
  @IsEnum(StockAdjustmentType)
  adjustmentType!: StockAdjustmentType;

  @ApiProperty({ example: '10.000000', description: 'Positive quantity to add or remove' })
  @IsString()
  @Matches(QTY_DECIMAL_REGEX)
  quantity!: string;

  @ApiPropertyOptional({ example: '100.000000', description: 'Required for OPENING or COUNT_GAIN' })
  @IsOptional()
  @IsString()
  @Matches(QTY_DECIMAL_REGEX)
  unitCost?: string;

  @ApiProperty({ example: 'Physical stock count variance' })
  @IsString()
  @MinLength(3)
  @MaxLength(255)
  reason!: string;

  @ApiPropertyOptional({ example: '2026-12-19' })
  @IsOptional()
  @Matches(ISO_DATE_REGEX)
  adjustmentDate?: string;
}

export class StockTransferItemInputDto {
  @ApiProperty()
  @IsUUID()
  productId!: string;

  @ApiProperty({ example: '5.000000' })
  @IsString()
  @Matches(QTY_DECIMAL_REGEX)
  quantity!: string;
}

export class CreateStockTransferDto {
  @ApiProperty()
  @IsUUID()
  fromBranchId!: string;

  @ApiProperty()
  @IsUUID()
  toBranchId!: string;

  @ApiProperty({ example: '2026-12-19' })
  @Matches(ISO_DATE_REGEX)
  transferDate!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  notes?: string;

  @ApiProperty({ type: [StockTransferItemInputDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => StockTransferItemInputDto)
  items!: StockTransferItemInputDto[];
}

export class ImportProductsCsvDto {
  @ApiProperty({
    example: 'name,sku,sellingPrice,defaultPurchaseCost,unit,minStockLevel\nSugar 50kg,SUG-50,4100,3600,bag,5',
  })
  @IsString()
  @MinLength(5)
  @MaxLength(500_000)
  csvText!: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  dryRun?: boolean;
}
