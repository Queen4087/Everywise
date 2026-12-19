import Decimal from 'decimal.js';

export interface ParsedProductCsvRow {
  rowNumber: number;
  name: string;
  sku: string;
  unit: string;
  defaultPurchaseCost: string;
  sellingPrice: string;
  minStockLevel: string;
  barcode?: string;
}

export interface ProductCsvImportResult {
  validRows: ParsedProductCsvRow[];
  errors: Array<{ rowNumber: number; sku?: string; message: string }>;
}

function splitCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function parsePositiveDecimal(raw: string, decimals: number): string | null {
  const cleaned = raw.trim();
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  try {
    const d = new Decimal(cleaned);
    if (d.isNegative()) return null;
    return d.toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP).toFixed(decimals);
  } catch {
    return null;
  }
}

/**
 * Parse and validate a CSV string for bulk product imports.
 * Expected header columns (order-flexible):
 * name, sku, sellingPrice (or selling_price), [unit], [defaultPurchaseCost], [minStockLevel], [barcode]
 */
export function parseProductsCsv(
  csvText: string,
  existingSkus: Set<string>,
): ProductCsvImportResult {
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    return {
      validRows: [],
      errors: [{ rowNumber: 1, message: 'CSV must include a header row and at least one data row.' }],
    };
  }

  const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
  const colIdx = (...names: string[]) => headers.findIndex((h) => names.includes(h));

  const nameIdx = colIdx('name', 'productname');
  const skuIdx = colIdx('sku', 'code');
  const priceIdx = colIdx('sellingprice', 'price', 'saleprice');
  const costIdx = colIdx('defaultpurchasecost', 'cost', 'purchasecost');
  const unitIdx = colIdx('unit', 'uom');
  const minIdx = colIdx('minstocklevel', 'minstock', 'reorderlevel');
  const barcodeIdx = colIdx('barcode');

  if (nameIdx === -1 || skuIdx === -1 || priceIdx === -1) {
    return {
      validRows: [],
      errors: [
        {
          rowNumber: 1,
          message: 'Required header columns missing. Include at least: name, sku, sellingPrice.',
        },
      ],
    };
  }

  const validRows: ParsedProductCsvRow[] = [];
  const errors: Array<{ rowNumber: number; sku?: string; message: string }> = [];
  const seenSkus = new Set<string>();

  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i]);
    const rowNumber = i + 1;
    const name = (cols[nameIdx] ?? '').trim();
    const sku = (cols[skuIdx] ?? '').trim().toUpperCase();
    const rawPrice = cols[priceIdx] ?? '';
    const rawCost = costIdx !== -1 ? cols[costIdx] ?? '0' : '0';
    const rawMin = minIdx !== -1 ? cols[minIdx] ?? '5' : '5';
    const unit = (unitIdx !== -1 ? cols[unitIdx] ?? 'pcs' : 'pcs').trim() || 'pcs';
    const barcode = barcodeIdx !== -1 ? (cols[barcodeIdx] ?? '').trim() || undefined : undefined;

    if (name.length < 2) {
      errors.push({ rowNumber, sku: sku || undefined, message: 'Product name must be at least 2 characters.' });
      continue;
    }
    if (sku.length < 2) {
      errors.push({ rowNumber, sku: sku || undefined, message: 'SKU must be at least 2 characters.' });
      continue;
    }
    if (existingSkus.has(sku)) {
      errors.push({ rowNumber, sku, message: `SKU "${sku}" already exists in this business.` });
      continue;
    }
    if (seenSkus.has(sku)) {
      errors.push({ rowNumber, sku, message: `Duplicate SKU "${sku}" inside CSV file.` });
      continue;
    }

    const sellingPrice = parsePositiveDecimal(rawPrice, 4);
    if (!sellingPrice) {
      errors.push({ rowNumber, sku, message: `Invalid sellingPrice "${rawPrice}".` });
      continue;
    }

    const defaultPurchaseCost = parsePositiveDecimal(rawCost || '0', 6);
    if (!defaultPurchaseCost) {
      errors.push({ rowNumber, sku, message: `Invalid defaultPurchaseCost "${rawCost}".` });
      continue;
    }

    const minStockLevel = parsePositiveDecimal(rawMin || '5', 6);
    if (!minStockLevel) {
      errors.push({ rowNumber, sku, message: `Invalid minStockLevel "${rawMin}".` });
      continue;
    }

    seenSkus.add(sku);
    validRows.push({
      rowNumber,
      name: name.slice(0, 160),
      sku: sku.slice(0, 64),
      unit: unit.slice(0, 24),
      defaultPurchaseCost,
      sellingPrice,
      minStockLevel,
      barcode: barcode?.slice(0, 64),
    });
  }

  return { validRows, errors };
}
